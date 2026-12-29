import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";

type Wrap = NonNullable<Parameters<OpenClawPluginApi["registerProvider"]>[0]["wrapStreamFn"]>;
export type StreamFn = NonNullable<Parameters<Wrap>[0]["streamFn"]>;
type Stream = Awaited<ReturnType<StreamFn>>;
type Event = Stream extends AsyncIterable<infer E> ? E : never;
type Answer = Extract<Event, { type: "done" }>["message"];
type Context = Parameters<StreamFn>[1];
type Options = Parameters<StreamFn>[2];

/** Sem nada do modelo neste tempo, faz-se o mesmo pedido outra vez e fica-se com o que responder primeiro. */
export const SLOW_MS = 3_000;
/** Quantas vezes se lhe pede que faça o que prometeu. */
const MOST_RETRIES = 2;
export const NUDGE = "[Sistema, não é a pessoa] Você disse que ia fazer isso e parou, e a pessoa ficou à espera. Use agora a ferramenta certa, sem anunciar. Não diga que vai fazer.";
export const GAVE_UP = "Não consegui fazer isso agora. Peça de novo daqui a pouco.";

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const START = "(?:(?:certo|claro|ok|okay|esta bem|tudo bem|tudo certo|pode deixar|entendi|perfeito|combinado|com certeza|sim|beleza|bom|olha)[,.!:; ]+)*(?:[a-z]+, )?";
/** Procurar ou consultar, ou pedir para esperar. "Vou lembrar você às nove" não é disto. */
const LOOK = "(?:pesquis|procur|busc|verific|consult|chec|confer|confir|olhad|investig|levant|reun|averigu|analis|abrir|acess|ver(?![a-z])|dar uma)";
const PROMISE = new RegExp(`^${START}(?:(?:ja |entao |agora )?(?:vou|irei|deixa|deixe|deixa-me|permita)\\b[^.!?…:]{0,40}?\\b${LOOK}|(?:ja )?(?:estou|to)(?: ja)? (?:vendo|pesquisando|procurando|buscando|verificando|consultando|checando)|(?:so )?(?:um|uns) (?:momento|momentinho|instante|instantinho|segundo|segundinho|minutinho)s?(?=$|[,.!…]| (?:por favor|so|que))|aguarde|espere? (?:ai|um))`);
/** Promete mudar alguma coisa. Só é uma promessa vazia se nesta resposta ainda não usou nenhuma ferramenta. */
const CHANGE = new RegExp(`^${START}(?:ja |entao |agora )?(?:vou|irei)\\b[^.!?…:]{0,20}?\\b(?:lembr|avis|registr|registar|anot|guard|salv|segu|acompanh|adicion|acrescent|configur|ativ|deslig|lig|acend|apag|marc|agend|cri|envi|mand|abr|fech)`);
/** Ainda pode vir a ser uma promessa: não se mostra já. */
const OPENING = new RegExp(`^${START}(?:ja |entao |agora )?(?:vou|irei|deixa|deixe|deixa-me|permita|estou|to|so|um|uns|aguarde|espere?)?(?:\\s|$)`);
const LONGEST = 220;
/** Um agente demora mais de um minuto: a frase que o anuncia ouve-se. */
const SLOW_TOOL = /^astro_agent_/;

/** O texto só promete que vai fazer alguma coisa, sem dizer nada. */
export const promises = (text: string, acted = true) => text.length <= LONGEST && !/https?:|\?\s*$/.test(text)
  && (PROMISE.test(plain(text)) && !/\d/.test(text) || !acted && CHANGE.test(plain(text)));

/** Com este princípio ainda não se sabe se é uma promessa. */
function undecided(text: string, acted: boolean): boolean {
  const said = plain(text);
  if (said.length < 6) return true;
  if (PROMISE.test(said) || !acted && CHANGE.test(said)) return text.length <= LONGEST;
  const opening = OPENING.exec(said)?.[0].trim();
  return opening !== undefined && opening !== "" && said.length - opening.length < 48 && !/[.!?…]\s/.test(said.slice(opening.length));
}

const textOf = (answer: Answer) => answer.content.map((part) => part.type === "text" ? part.text : "").join("").trim();
const calls = (answer: Answer) => answer.content.some((part) => part.type === "toolCall");
/** A mesma resposta sem o que veio antes das ferramentas. */
const bare = (answer: Answer): Answer => ({ ...answer, content: answer.content.filter((part) => part.type !== "text") });

/** O que se vai entregando a quem pediu a resposta. */
class Relay implements AsyncIterable<Event> {
  readonly #events: Event[] = [];
  #more: (() => void) | undefined;
  #ended = false;
  #finish!: (answer: Answer) => void;
  readonly #answer = new Promise<Answer>((ok) => { this.#finish = ok; });

  push(event: Event): void {
    this.#events.push(event);
    if (event.type === "done" || event.type === "error") {
      this.#ended = true;
      this.#finish(event.type === "done" ? event.message : event.error);
    }
    this.#more?.();
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<Event> {
    for (let at = 0; ; at++) {
      while (at >= this.#events.length) {
        if (this.#ended) return;
        await new Promise<void>((ok) => { this.#more = ok; });
      }
      yield this.#events[at]!;
    }
  }

  result(): Promise<Answer> { return this.#answer; }
}

interface Call { readonly events: AsyncIterator<Event>; readonly stop: () => void }

/** Faz o pedido e, se o modelo demorar a começar, faz outro igual. O que começar primeiro fica, e o outro pára. */
async function quickest(start: (signal: AbortSignal) => Promise<Call>, signal: AbortSignal | undefined, slowMs: number, onSlow: () => void): Promise<{ first: Event[]; events: AsyncIterator<Event> }> {
  const open = async () => {
    const stop = new AbortController();
    const call = await start(signal ? AbortSignal.any([signal, stop.signal]) : stop.signal);
    const first: Event[] = [];
    for (;;) {
      const { done, value } = await call.events.next();
      if (done) break;
      first.push(value);
      // "start" só diz que a ligação abriu.
      if (value.type !== "start") break;
    }
    return { first, events: call.events, stop };
  };
  const stops: Array<ReturnType<typeof open>> = [open()];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((ok) => { timer = setTimeout(() => ok(undefined), slowMs); });
  let won = await Promise.race([stops[0]!, late]).finally(() => clearTimeout(timer));
  if (!won && !signal?.aborted) {
    onSlow();
    stops.push(open());
    const good = stops.map((one) => one.then((call) => call.first.at(-1)?.type === "error" ? Promise.reject(new Error("falhou")) : call));
    won = await Promise.any(good).catch(() => undefined);
  }
  won ??= await stops[0]!;
  for (const one of stops) void one.then((call) => { if (call !== won) call.stop.abort(); }, () => undefined);
  return won;
}

export interface Notes { readonly slow: () => void; readonly promised: (again: boolean) => void }

/**
 * O modelo gratuito diz às vezes "vou pesquisar" e pára aí. Isto segura o princípio da resposta até se
 * saber: se só prometeu, pede-se-lhe que faça; se prometeu e fez, a promessa não se ouve.
 */
export function steady(streamFn: StreamFn, notes: Notes, slowMs = SLOW_MS): StreamFn {
  return (model, context, options) => {
    const out = new Relay();
    const acted = context.messages.slice(context.messages.findLastIndex((message) => message.role === "user")).some((message) => message.role === "toolResult");
    const pump = async () => {
      let asked: Context = context;
      let sending: Options = options;
      for (let tries = 0; ; tries++) {
        const { first, events } = await quickest(async (signal) => {
          const stream = await streamFn(model, asked, { ...sending, signal });
          return { events: stream[Symbol.asyncIterator]() as AsyncIterator<Event>, stop: () => undefined };
        }, options?.signal, slowMs, notes.slow);
        const held: Event[] = [];
        let said = "";
        let state: "holding" | "open" | "acting" = "holding";
        /** Quantas partes de texto se tiraram antes da ferramenta. */
        let gone = 0;
        let ended: Answer | undefined;
        const take = (event: Event) => {
          if (state === "open") return out.push(event);
          if (state === "acting") return out.push(without(event, gone));
          if (event.type === "done") { ended = event.message; return; }
          held.push(event);
          if (event.type === "text_delta") said += event.delta;
          const acting = event.type === "toolcall_start";
          const tool = acting ? event.partial.content[event.contentIndex] : undefined;
          if (acting && promises(said, acted) && !(tool?.type === "toolCall" && SLOW_TOOL.test(tool.name))) {
            state = "acting";
            gone = new Set(held.filter((one) => one.type === "text_start").map((one) => one.contentIndex)).size;
            for (const one of held) if (!one.type.startsWith("text_")) out.push(without(one, one.type === "start" ? 0 : gone));
          } else if (acting || event.type === "error" || event.type === "text_delta" && !undecided(said, acted)) {
            state = "open";
            for (const one of held) out.push(one);
          }
        };
        for (const event of first) take(event);
        for (;;) {
          const { done, value } = await events.next();
          if (done) break;
          take(value);
        }
        if (state !== "holding") return;
        if (!ended) throw new Error("a resposta do modelo acabou a meio");
        const kept = context.tools?.length && !calls(ended) && promises(textOf(ended), acted);
        if (!kept) {
          for (const one of held) out.push(one);
          return out.push({ type: "done", reason: ended.stopReason === "length" ? "length" : ended.stopReason === "toolUse" ? "toolUse" : "stop", message: ended });
        }
        notes.promised(tries < MOST_RETRIES);
        if (tries === MOST_RETRIES) return say(out, { ...ended, content: [{ type: "text", text: GAVE_UP }] });
        asked = { ...context, messages: [...context.messages, ended, { role: "user", content: NUDGE, timestamp: Date.now() }] };
        // Depois de falhar uma vez, já não pode responder só com palavras.
        if (tries > 0) sending = { ...options, onPayload: async (payload, target) => ({ ...(await options?.onPayload?.(payload, target) ?? payload) as object, tool_choice: "required" }) };
      }
    };
    void pump().catch((error: unknown) => out.push(failure(model, options?.signal?.aborted === true, error)));
    return out;
  };
}

/** Um acontecimento sem as partes de texto que vieram antes da ferramenta. */
function without(event: Event, gone: number): Event {
  if (event.type === "done") return { ...event, message: bare(event.message) };
  if (event.type === "error") return event;
  const partial = "partial" in event && event.partial ? { partial: bare(event.partial) } : {};
  return { ...event, ...partial, ..."contentIndex" in event && { contentIndex: event.contentIndex - gone } } as Event;
}

function say(out: Relay, message: Answer): void {
  const text = textOf(message);
  out.push({ type: "start", partial: { ...message, content: [] } });
  out.push({ type: "text_start", contentIndex: 0, partial: { ...message, content: [{ type: "text", text: "" }] } });
  out.push({ type: "text_delta", contentIndex: 0, delta: text, partial: message });
  out.push({ type: "text_end", contentIndex: 0, content: text, partial: message });
  out.push({ type: "done", reason: "stop", message });
}

function failure(model: Parameters<StreamFn>[0], aborted: boolean, error: unknown): Event {
  const reason = aborted ? "aborted" : "error";
  return {
    type: "error", reason,
    error: {
      role: "assistant", content: [], api: model.api, provider: model.provider, model: model.id, stopReason: reason, timestamp: Date.now(),
      errorMessage: error instanceof Error ? error.message : String(error),
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    },
  };
}
