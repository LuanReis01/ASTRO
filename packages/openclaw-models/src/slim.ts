import type { Said } from "./said.ts";
import { promises } from "./steady.ts";
import { GROUPS, OPEN, wanted, type Group } from "./tools.ts";
import { isUpdate, updated } from "./updates.ts";

interface Part { readonly type: string; readonly text?: string; readonly name?: string; readonly arguments?: unknown }
interface Message { readonly role: string; readonly content?: string | readonly Part[]; readonly toolName?: string }
interface Tool { readonly name: string; readonly description?: string; readonly parameters?: unknown }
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
  // Nome e natureza, que o "Quem você é" já diz.
  "Identidade",
]);
/** O mesmo, no contexto que acompanha cada mensagem. */
const UNUSED_CONTEXT = new Set(["Message Context", "Conversation Behavior"]);

/** Só servem quando o contexto desta mensagem traz isto. */
const ONLY_WITH: ReadonlyArray<readonly [section: string, mark: RegExp]> = [
  ["Hábitos", /Pedido que o usuário repete/],
  // A página diz quando a mensagem foi falada. Ele também pode pedir para ouvir uma resposta escrita.
  ["Quando a conversa é por voz", /voz alta|áudio|\bouvir\b/i],
];
/** Do OpenClaw, e o ASTRO chama os seus agentes por ferramentas próprias. */
const NEVER = ["agents_list"];

/** Quantas mensagens da pessoa contam para decidir que ferramentas vão. */
const RECENT = 3;
/**
 * O que vai das mensagens antigas. Uma conversa aberta o dia todo chegava a 16 mil tokens por pergunta, e o
 * modelo demorava o dobro a começar. O resto continua guardado, e o modelo procura-o com o conjunto "conversas".
 */
const MOST_TURNS = 10;
const MOST_LETTERS = 12_000;
/** Um resultado de ferramenta da pergunta anterior ainda serve para "e o segundo?"; dos outros basta uma amostra. */
const LAST_RESULT = 1_500;
const OLD_RESULT = 200;
const CARRIER = "OpenClaw runtime context:";

const text = ({ content }: Message) =>
  typeof content === "string" ? content : (content ?? []).map((part) => part.text ?? "").join("\n");
const carrier = (message: Message) => message.role === "user" && text(message).trimStart().startsWith(CARRIER);

/** Tira as partes com estes títulos. Cada uma vai até ao título seguinte. */
function without(source: string, titles: ReadonlySet<string>): string {
  return source.split(/^(?=#{1,3} )/m)
    .filter((part) => !titles.has(/^#+ (.*)/.exec(part)?.[1]?.trim() ?? "")).join("");
}

/** O OpenClaw dá o caminho inteiro de cada ficheiro das instruções. Ao modelo basta o nome, e assim o tamanho não depende da pasta. */
const named = (source: string) => source.replace(/^## \/\S*\/([^\/\s]+\.md)$/gm, "## $1")
  // Comandos do OpenClaw, que a pessoa não usa.
  .replace(/^Reasoning=\S+ .*\/reasoning.*\n/gm, "");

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

/** Marca do OpenClaw no princípio de uma mensagem que traz contexto antes das palavras da pessoa. */
const CONTEXT_MARK = "⟦openclaw:ctx⟧";
/** As palavras da pessoa. Depois de reiniciar já não se sabe onde começam: ficam as do último parágrafo. */
const spoken = (source: string, said: Said) =>
  said.find(source) ?? (source.includes(CONTEXT_MARK) ? source.trimEnd().split(/\n\s*\n/).at(-1) : undefined);
/** Do que acompanhou uma mensagem antiga só interessa a hora: a memória e a agenda de agora vêm com a atual. */
const old = (source: string, said: Said) => {
  const words = spoken(source, said);
  return words === undefined ? source : `${/^\[[^\]\n]*\] /.exec(source)?.[0] ?? ""}${words}`;
};

const clip = (source: string, most: number) => source.length > most ? `${source.slice(0, most)}…` : source;

/** Um documento que o ASTRO escreveu ia inteiro em todas as perguntas seguintes. O modelo volta a lê-lo se precisar. */
const lighter = (message: Message): Message => typeof message.content === "string" || !message.content ? message : {
  ...message,
  content: message.content.map((part) => part.type !== "toolCall" || typeof part.arguments !== "object" || part.arguments === null ? part : {
    ...part, arguments: Object.fromEntries(Object.entries(part.arguments).map(([key, value]) => [key, typeof value === "string" ? clip(value, OLD_RESULT) : value])),
  }),
};

/** Uma resposta antiga sem o "vou pesquisar", para o modelo não o imitar. */
function kept(message: Message): Message[] {
  if (typeof message.content === "string") return promises(message.content) ? [] : [message];
  const content = (message.content ?? []).filter((part) => part.type !== "text" || !promises(part.text ?? ""));
  return content.length ? [{ ...message, content }] : [];
}

/** As últimas perguntas e respostas que cabem, da mais antiga para a mais nova. As duas últimas vão sempre. */
function recentOnly(messages: readonly Message[]): Message[] {
  const people = messages.flatMap((message, at) => message.role === "user" && !carrier(message) ? [at] : []);
  if (people.length < 2) return [...messages];
  const [previous, current] = [people.at(-2)!, people.at(-1)!];
  const short = messages.slice(0, current).map((message, at) => message.role === "toolResult" ? [edit(message, (source) => clip(source, at > previous ? LAST_RESULT : OLD_RESULT))]
    : message.role === "assistant" ? kept(at > previous ? message : lighter(message)) : [message]);
  let from = previous;
  let letters = 0;
  for (const start of people.slice(-MOST_TURNS, -2).reverse()) {
    letters += short.slice(start, from).flat().reduce((sum, message) => sum + text(message).length, 0);
    if (letters > MOST_LETTERS) break;
    from = start;
  }
  return [...short.slice(from).flat(), ...messages.slice(current)];
}

function openGroups(messages: readonly Message[], said: Said): Set<string> {
  const people = messages.flatMap((message, at) => message.role === "user" && !carrier(message) ? [at] : []);
  const recent = messages.slice(people.at(-RECENT) ?? 0);
  const asked = messages.slice(0, people.at(-1) ?? 0).findLast((message) => message.role === "assistant" && text(message) !== "");
  const open = wanted(recent.filter((m) => m.role === "user" && !carrier(m)).map((m) => spoken(text(m), said) ?? text(m)), asked && text(asked));
  // Um plugin que mande usar uma ferramenta, no contexto desta mensagem, precisa dela à vista.
  const now = messages.slice(people.at(-1) ?? 0).filter((m) => m.role === "user").map(text).join("\n");
  for (const group of GROUPS) if (group.tools.some((name) => now.includes(name))) open.add(group.name);
  // E um procedimento precisa das ferramentas de que os passos falam, que a pessoa não disse ao pedi-lo pelo nome.
  const steps = [...now.matchAll(/^Passos de .+$/gm)].map(([line]) => line);
  const reads = recent.flatMap((message) => (message.role === "toolResult" && message.toolName === "astro_procedure_read" ? [text(message)] : []));
  if (steps.length + reads.length) for (const name of wanted([...steps, ...reads])) open.add(name);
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

/** As mudanças às instruções vão nas próprias instruções: não são palavras da pessoa, e não se perdem com as mensagens antigas. */
function settled<T extends Request>(request: T): T {
  const updates = request.messages.filter((message) => message.role === "user" && isUpdate(text(message)));
  if (updates.length === 0 || request.systemPrompt === undefined) return request;
  return { ...request, systemPrompt: updates.map(text).reduce(updated, request.systemPrompt), messages: request.messages.filter((message) => !updates.includes(message)) };
}

/**
 * Deixa num pedido só o que o modelo gratuito precisa para lhe responder. O que sai continua
 * disponível: o modelo vê os nomes dos conjuntos fechados e abre-os com uma ferramenta.
 */
export function slim<T extends Request>(sent: T, said: Said): T {
  const request = settled(sent);
  const tools = request.tools ?? [];
  const names = new Set(tools.map((tool) => tool.name));
  const open = openGroups(request.messages, said);
  // Sem a ferramenta que os abre, esconder um conjunto seria perdê-lo.
  const away: Group[] = names.has(OPEN) ? GROUPS.filter((group) => !open.has(group.name)) : [];
  // Sem a conta Google ou a casa ligadas, essas ferramentas nem existem: não há o que oferecer.
  const closed = away.filter((group) => group.tools.some((name) => names.has(name)));
  const hidden = new Set([...NEVER, ...closed.flatMap((group) => group.tools)]);
  if (closed.length === 0) hidden.add(OPEN);
  // Só se oferecem os fechados: o modelo gastava uma volta a abrir o que já tinha à mão.
  const groups = { type: "array", minItems: 1, items: { type: "string", enum: closed.map((group) => group.name) } };
  const current = request.messages.findLastIndex(carrier);
  const latest = request.messages.findLastIndex((message) => message.role === "user" && !carrier(message));
  const now = [current, latest].map((at) => at < 0 ? "" : text(request.messages[at]!)).join("\n");
  const idle = ONLY_WITH.filter(([, mark]) => !mark.test(now)).map(([section]) => section);
  const titles = new Set([...UNUSED, ...idle, ...away.flatMap((group) => group.sections)]);

  const messages = request.messages.flatMap((message, at) => {
    if (message.role !== "user") return [message];
    // Cada mensagem traz o seu contexto, e o mais recente substitui os anteriores.
    if (carrier(message)) return at === current ? [edit(message, slimContext)] : [];
    return [at === latest ? message : edit(message, (source) => old(source, said))];
  });

  return {
    ...request,
    ...request.systemPrompt === undefined ? {} : { systemPrompt: named(without(request.systemPrompt, titles)) },
    messages: recentOnly(messages),
    ...request.tools === undefined ? {} : {
      tools: tools.filter((tool) => !hidden.has(tool.name)).map((tool) => tool.name !== OPEN ? tool : {
        ...tool, description: `${tool.description}\n${closed.map((group) => `- ${group.name}: ${group.about}`).join("\n")}`,
        parameters: { ...tool.parameters as object, properties: { groups } },
      }),
    },
  };
}

const RUNTIME = /\n+Runtime: agent=[^\n]*\s*$/;

/**
 * O OpenClaw acaba a mensagem com a máquina e as pastas em que corre, colado às palavras da pessoa. Junta-o depois
 * de slim, por isso só se tira do pedido já feito.
 */
export function withoutRuntime(payload: unknown): unknown {
  const { messages } = payload as { messages?: unknown };
  if (!Array.isArray(messages)) return payload;
  return { ...payload as object, messages: (messages as Message[]).map((message) => message.role === "user" ? edit(message, (source) => source.replace(RUNTIME, "")) : message) };
}
