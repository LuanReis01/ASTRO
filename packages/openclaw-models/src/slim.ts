import type { Said } from "./said.ts";
import { GROUPS, OPEN, wanted, type Group } from "./tools.ts";

interface Part { readonly type: string; readonly text?: string; readonly name?: string; readonly arguments?: unknown }
interface Message { readonly role: string; readonly content?: string | readonly Part[] }
interface Tool { readonly name: string; readonly description?: string }
export interface Request {
  readonly systemPrompt?: string;
  readonly messages: readonly Message[];
  readonly tools?: readonly Tool[];
}

/**
 * Partes das instruções do OpenClaw que não dizem respeito ao ASTRO: programar, configurar o OpenClaw,
 * outras aplicações, e a lista de ferramentas, que o pedido já leva. As que explicam o que é contexto e
 * o que são palavras da pessoa ficam. Uma parte com outro nome também fica: gasta mais, mas nada se perde.
 */
const UNUSED = new Set([
  "Execution Bias", "Promised Work", "Workspace", "Workspace Files (injected)", "Tooling", "Tool Call Style", "Care", "OpenClaw Control",
  "Model Aliases", "Documentation", "Assistant Output Directives", "Control UI Embed", "Control UI Side Chat", "Messaging", "Collapsible Details",
]);
/** O mesmo, no contexto que acompanha cada mensagem. */
const UNUSED_CONTEXT = new Set(["Message Context", "Conversation Behavior"]);

/** Quantas mensagens da pessoa contam para decidir que ferramentas vão. */
const RECENT = 3;
const CARRIER = "OpenClaw runtime context:";

const text = ({ content }: Message) =>
  typeof content === "string" ? content : (content ?? []).map((part) => part.text ?? "").join("\n");
const carrier = (message: Message) => message.role === "user" && text(message).trimStart().startsWith(CARRIER);

/** Tira as partes com estes títulos. Cada uma vai até ao título seguinte. */
function without(source: string, titles: ReadonlySet<string>): string {
  return source.split(/^(?=#{1,3} )/m)
    .filter((part) => !titles.has(/^#+ (.*)/.exec(part)?.[1]?.trim() ?? "")).join("");
}

/** O contexto acaba com dados e uma linha de fecho que não têm título e por isso ficam agarrados à última parte. */
function slimContext(source: string): string {
  const data = source.search(/^Conversation data \(/m);
  const end = data < 0 ? source.lastIndexOf("\nEnd OpenClaw runtime context.") : data;
  return end < 0 ? source : `${without(source.slice(0, end), UNUSED_CONTEXT).trimEnd()}\n\n${source.slice(end).trimStart()}`;
}

const edit = (message: Message, change: (source: string) => string): Message => ({
  ...message,
  content: typeof message.content === "string" ? change(message.content)
    : (message.content ?? []).map((part) => part.text === undefined ? part : { ...part, text: change(part.text) }),
});

/** Do que acompanhou uma mensagem antiga só interessa a hora: a memória e a agenda de agora vêm com a atual. */
const old = (source: string, said: Said) => {
  const words = said.find(source);
  return words === undefined ? source : `${/^\[[^\]\n]*\] /.exec(source)?.[0] ?? ""}${words}`;
};

function openGroups(messages: readonly Message[], said: Said): Set<string> {
  const people = messages.flatMap((message, at) => message.role === "user" && !carrier(message) ? [at] : []);
  const recent = messages.slice(people.at(-RECENT) ?? 0);
  const open = wanted(recent.filter((m) => m.role === "user" && !carrier(m)).map((m) => said.find(text(m)) ?? text(m)));
  // Um plugin que mande usar uma ferramenta, no contexto desta mensagem, precisa dela à vista.
  const now = messages.slice(people.at(-1) ?? 0).filter((m) => m.role === "user").map(text).join("\n");
  for (const group of GROUPS) if (group.tools.some((name) => now.includes(name))) open.add(group.name);
  for (const message of recent) {
    if (message.role !== "assistant" || typeof message.content === "string") continue;
    for (const part of message.content ?? []) {
      if (part.type !== "toolCall") continue;
      // O que já se usou nesta conversa continua à mão, e o que o modelo pediu aparece na volta seguinte.
      for (const group of GROUPS) if (group.tools.includes(part.name ?? "")) open.add(group.name);
      const asked = part.name === OPEN ? (part.arguments as { groups?: unknown } | undefined)?.groups : undefined;
      for (const name of Array.isArray(asked) ? asked : [asked]) if (typeof name === "string") open.add(name);
    }
  }
  return open;
}

/**
 * Deixa num pedido só o que o modelo gratuito precisa para lhe responder. O que sai continua
 * disponível: o modelo vê os nomes dos conjuntos fechados e abre-os com uma ferramenta.
 */
export function slim<T extends Request>(request: T, said: Said): T {
  const tools = request.tools ?? [];
  const names = new Set(tools.map((tool) => tool.name));
  const open = openGroups(request.messages, said);
  // Sem a ferramenta que os abre, esconder um conjunto seria perdê-lo.
  const away: Group[] = names.has(OPEN) ? GROUPS.filter((group) => !open.has(group.name)) : [];
  // Sem a conta Google ou a casa ligadas, essas ferramentas nem existem: não há o que oferecer.
  const closed = away.filter((group) => group.tools.some((name) => names.has(name)));
  const hidden = new Set(closed.flatMap((group) => group.tools));
  if (closed.length === 0) hidden.add(OPEN);
  const titles = new Set([...UNUSED, ...away.flatMap((group) => group.sections)]);
  const current = request.messages.findLastIndex(carrier);
  const latest = request.messages.findLastIndex((message) => message.role === "user" && !carrier(message));

  return {
    ...request,
    ...request.systemPrompt === undefined ? {} : { systemPrompt: without(request.systemPrompt, titles) },
    // Cada mensagem traz o seu contexto, e o mais recente substitui os anteriores.
    messages: request.messages.flatMap((message, at) => {
      if (message.role !== "user") return [message];
      if (carrier(message)) return at === current ? [edit(message, slimContext)] : [];
      return [at === latest ? message : edit(message, (source) => old(source, said))];
    }),
    ...request.tools === undefined ? {} : {
      tools: tools.filter((tool) => !hidden.has(tool.name)).map((tool) => tool.name !== OPEN ? tool : {
        ...tool, description: `${tool.description}\n${closed.map((group) => `- ${group.name}: ${group.about}`).join("\n")}`,
      }),
    },
  };
}
