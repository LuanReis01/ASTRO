import type { StreamFn } from "./steady.ts";

type Stream = Awaited<ReturnType<StreamFn>>;
type Event = Stream extends AsyncIterable<infer E> ? E : never;
type Answer = Extract<Event, { type: "done" }>["message"];
type Part = Answer["content"][number];
type Call = Extract<Part, { type: "toolCall" }>;

/** O que o Gemma pensa para si vem entre estas marcas. */
const THOUGHT = /<\|channel>[\s\S]*?<channel\|>/g;
const UNCLOSED = /<\|channel>[\s\S]*$/;
const MARK = /<\|[a-z_"]{1,20}\|?>|<[a-z_]{1,20}\|>/g;
/** O fim do texto ainda pode vir a ser uma marca. */
const MAYBE = /<(?:\||\|?[a-z_"]{1,20}\|?)?$/;
/** A chamada a uma ferramenta escrita como texto, a imitar o histórico: "[tool call id=… name=astro_home_sync] {…}". Lia-se em voz alta. */
const TYPED = /\[tool call[\s\S]*$/;
const MAYBE_TYPED = /\[(?:t(?:o(?:o(?:l(?: (?:c(?:a(?:l)?)?)?)?)?)?)?)?$/;
const typedCall = (text: string) => TYPED.test(text);

/** O texto sem as marcas internas do modelo. A meio, segura o que ainda pode ser uma. */
export function visible(text: string, ended: boolean): string {
  if (!/[<[]/.test(text)) return text;
  const clean = text.replace(TYPED, "").replace(THOUGHT, "").replace(UNCLOSED, "").replace(MARK, "");
  const shown = ended ? clean.replace(/<\|[a-z_"]*$/, "") : clean.replace(MAYBE, "").replace(MAYBE_TYPED, "");
  return /^\s*<\|?[a-z_"]+\|?>/.test(text) ? shown.trimStart() : shown;
}

/** Os objetos JSON colados num só texto, ou nada se não for isso. */
export function unglue(text: string): Record<string, unknown>[] | undefined {
  const found: Record<string, unknown>[] = [];
  let depth = 0;
  let from = 0;
  let quoted = false;
  for (let at = 0; at < text.length; at++) {
    const one = text[at];
    if (quoted) {
      if (one === "\\") at++;
      else if (one === '"') quoted = false;
    } else if (one === '"') quoted = true;
    else if (one === "{") depth++;
    else if (one === "}" && --depth === 0) {
      try { found.push(JSON.parse(text.slice(from, at + 1)) as Record<string, unknown>); } catch { return undefined; }
      from = at + 1;
    }
  }
  return depth === 0 && !text.slice(from).trim() && found.length > 0 ? found : undefined;
}

const tidy = (answer: Answer, ended: boolean): Answer => answer.content.some((part) => part.type === "text" && /[<[]/.test(part.text))
  ? { ...answer, content: answer.content.map((part) => part.type === "text" ? { ...part, text: visible(part.text, ended) } : part) }
  : answer;

interface Heard { readonly id: string; readonly names: Set<string>; text: string }

/**
 * A Cloudflare manda às vezes duas chamadas à mesma ferramenta com o mesmo `index`. O OpenClaw junta-as
 * pelo `index`, fica com dois JSON colados e recusa a resposta inteira. Aqui voltam a ser duas chamadas.
 */
function apart(answer: Answer, heard: ReadonlyMap<number, Heard>): { message: Answer; events: Event[] } | undefined {
  const split = [...heard].map(([at, { id, names, text }]) => ({ at, id, name: [...names][0]!, single: names.size === 1, args: unglue(text) }));
  if (!split.some(({ args }) => args && args.length > 1) || !split.every(({ args, single }) => args && single)) return undefined;
  const call = (one: (typeof split)[number], nth: number): Call =>
    ({ type: "toolCall", id: nth === 0 ? one.id : `${one.id}_${nth + 1}`, name: one.name, arguments: one.args![nth]! });
  // O OpenClaw já tirou as chamadas da resposta que recusou: cada uma volta ao seu lugar.
  const rest = answer.content.filter((part) => part.type !== "toolCall");
  const content: Part[] = [];
  for (let at = 0; at < answer.content.length + split.length && (rest.length > 0 || split.some((one) => one.at >= at)); at++) {
    const one = split.find((each) => each.at === at);
    const part = one ? call(one, 0) : rest.shift();
    if (part) content.push(part);
  }
  const extra = split.flatMap((one) => one.args!.slice(1).map((_, nth) => call(one, nth + 1)));
  const { errorMessage: _, ...sound } = answer;
  const message: Answer = { ...sound, stopReason: "toolUse", content: [...content, ...extra] };
  const events = message.content.flatMap((part, contentIndex): Event[] => {
    if (part.type !== "toolCall") return [];
    const end: Event = { type: "toolcall_end", contentIndex, toolCall: part, partial: message };
    return contentIndex < content.length ? [end] : [
      { type: "toolcall_start", contentIndex, partial: message },
      { type: "toolcall_delta", contentIndex, delta: JSON.stringify(part.arguments), partial: message },
      end,
    ];
  });
  return { message, events: [...events, { type: "done", reason: "toolUse", message }] };
}

/** Arranja o que a Cloudflare manda mal, antes de alguém o usar. */
export async function* mend(stream: AsyncIterable<Event>, onSplit: () => void, onTyped: () => void = () => {}): AsyncGenerator<Event> {
  const raw = new Map<number, string>();
  const calls = new Map<number, Heard>();
  for await (const event of stream) {
    if (event.type === "text_delta") {
      const before = raw.get(event.contentIndex) ?? "";
      raw.set(event.contentIndex, before + event.delta);
      const delta = visible(before + event.delta, false).slice(visible(before, false).length);
      if (delta) yield { ...event, delta, ...event.partial && { partial: tidy(event.partial, false) } };
      continue;
    }
    if (event.type === "text_end") {
      const all = raw.get(event.contentIndex) ?? event.content;
      const delta = visible(all, true).slice(visible(all, false).length);
      if (delta) yield { type: "text_delta", contentIndex: event.contentIndex, delta, partial: tidy(event.partial, true) };
      yield { ...event, content: visible(event.content, true), partial: tidy(event.partial, true) };
      continue;
    }
    if (event.type === "toolcall_start" || event.type === "toolcall_delta") {
      const part = event.partial?.content[event.contentIndex];
      const heard = calls.get(event.contentIndex) ?? { id: part?.type === "toolCall" ? part.id : "", names: new Set<string>(), text: "" };
      if (part?.type === "toolCall" && part.name) heard.names.add(part.name);
      if (event.type === "toolcall_delta") heard.text += event.delta;
      calls.set(event.contentIndex, heard);
    }
    if (event.type === "error" && event.reason === "error") {
      const fixed = apart(tidy(event.error, true), calls);
      if (fixed) {
        onSplit();
        yield* fixed.events;
        return;
      }
    }
    // O fim do texto pode só chegar depois do resto, e o que se vê já vem limpo: conta o que se ouviu.
    if (event.type === "done" && [...raw.values(), ...event.message.content.map((part) => part.type === "text" ? part.text : "")].some(typedCall)) onTyped();
    if (event.type === "done") yield { ...event, message: tidy(event.message, true) };
    else if ("partial" in event && event.partial) yield { ...event, partial: tidy(event.partial, false) } as Event;
    else yield event;
  }
}
