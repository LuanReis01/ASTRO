import { type Account, GoogleError } from "./account.ts";
import { at } from "./time.ts";

const MAX_TEXT = 8_000;
const ID = /^[0-9a-f]{8,32}$/i;

interface Part {
  readonly mimeType?: string;
  readonly filename?: string;
  readonly headers?: ReadonlyArray<{ readonly name: string; readonly value: string }>;
  readonly body?: { readonly data?: string };
  readonly parts?: readonly Part[];
}
interface Message {
  readonly id: string;
  readonly threadId: string;
  readonly labelIds?: readonly string[];
  readonly snippet?: string;
  readonly internalDate?: string;
  readonly payload?: Part;
}

export interface Summary {
  readonly id: string; readonly from: string; readonly subject: string; readonly date: string; readonly preview: string; readonly unread?: true | undefined;
}

export interface Draft {
  readonly to: readonly string[];
  readonly cc?: readonly string[] | undefined;
  readonly subject: string;
  readonly body: string;
  /** O id da mensagem a que responde. */
  readonly reply_to?: string | undefined;
}

const header = (part: Part | undefined, name: string) => part?.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? "";
const walk = (part: Part): Part[] => [part, ...(part.parts ?? []).flatMap(walk)];

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function entity(all: string, name: string): string {
  if (!name.startsWith("#")) return ENTITIES[name.toLowerCase()] ?? all;
  const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
}

export const plainOf = (html: string): string => html
  .replace(/<!--[\s\S]*?-->/g, "")
  .replace(/<(head|style|script|title)\b[\s\S]*?<\/\1\s*>/gi, "")
  .replace(/<(br|\/p|\/div|\/tr|\/li|\/h[1-6])\b[^>]*>/gi, "\n")
  .replace(/<[^>]*>/g, "")
  .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, entity);

function decode(part: Part): string {
  const bytes = Buffer.from(part.body?.data ?? "", "base64url");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    const charset = /charset="?([^";\s]+)/i.exec(header(part, "content-type"))?.[1] ?? "windows-1252";
    try { return new TextDecoder(charset).decode(bytes); } catch { return new TextDecoder("windows-1252").decode(bytes); }
  }
}

const tidy = (text: string) => text.replace(/\r/g, "").replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

export function textOf(payload: Part): string {
  const parts = walk(payload).filter((part) => !part.filename && part.body?.data);
  const plain = parts.filter((part) => part.mimeType === "text/plain").map(decode).join("\n");
  return tidy(plain.trim() ? plain : plainOf(parts.filter((part) => part.mimeType === "text/html").map(decode).join("\n")));
}

/** Só o endereço, em ASCII: um nome ao lado, ou uma letra parecida de outro alfabeto, podia enganar quem aprova. */
const ADDRESS = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;
/** "Envia para mim": a pessoa não precisa de dizer o próprio endereço. */
const SELF = /^(?:(?:para )?(?:me|mim|eu)(?: mesm[oa]| propri[oa])?|m(?:eu|y) ?(?:e-?mail|endereco|address)|myself|self|o proprio|(?:o )?usuario|user|senhor)$/;
const isSelf = (address: string) => SELF.test(address.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[<>"'.]/g, "").trim());

/** Troca "me" pelo endereço da conta, e recusa já os que o Gmail recusaria. */
export async function addressed(params: Readonly<Record<string, unknown>>, own: () => Promise<string>): Promise<{ params?: Record<string, unknown>; wrong?: string } | undefined> {
  const changed: Record<string, unknown> = {};
  for (const name of ["to", "cc"]) {
    const list = params[name];
    if (!Array.isArray(list)) continue;
    const next: string[] = [];
    for (const one of list) {
      if (typeof one !== "string") return undefined;
      const address = isSelf(one) ? await own() : one.trim();
      if (!ADDRESS.test(address)) return { wrong: `"${one}" não é um endereço de e-mail, e nada foi enviado. Corrija e chame outra vez: para o próprio usuário use "me", e para outra pessoa pergunte-lhe o endereço.` };
      if (!next.includes(address)) next.push(address);
    }
    if (next.length !== list.length || next.some((one, at) => one !== list[at])) changed[name] = next;
  }
  return Object.keys(changed).length ? { params: { ...params, ...changed } } : undefined;
}

/** Um cabeçalho fora do ASCII parte-se em bocados de 45 bytes, sem cortar uma letra ao meio. */
function encoded(text: string): string {
  if (/^[\x20-\x7e]*$/.test(text) && text.length < 900 && !text.includes("=?")) return text;
  const words: string[] = [];
  let word = "";
  for (const letter of text) {
    if (Buffer.byteLength(word + letter) > 45) { words.push(word); word = ""; }
    word += letter;
  }
  return [...words, word].map((part) => `=?UTF-8?B?${Buffer.from(part).toString("base64")}?=`).join("\r\n ");
}

export function compose(draft: Draft, original?: { readonly id: string; readonly references: string }): string {
  for (const address of [...draft.to, ...(draft.cc ?? [])]) if (!ADDRESS.test(address)) throw new Error(`Endereço de e-mail inválido: ${address}`);
  if (/\p{Cc}/u.test(draft.subject)) throw new Error("O assunto não pode ter mais de uma linha.");
  const lines = [
    `To: ${draft.to.join(",\r\n ")}`,
    ...(draft.cc?.length ? [`Cc: ${draft.cc.join(",\r\n ")}`] : []),
    `Subject: ${encoded(draft.subject)}`,
    ...(original?.id ? [`In-Reply-To: ${original.id}`, `References: ${[original.references, original.id].filter(Boolean).join("\r\n ")}`] : []),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(draft.body.replace(/\r?\n/g, "\r\n")).toString("base64").replace(/.{76}/g, "$&\r\n"),
  ];
  return lines.join("\r\n");
}

/** Vêm da mensagem de outra pessoa: só passa o que tem forma de identificador. */
const messageIds = (text: string) => (text.match(/<[\x21-\x3b\x3d\x3f-\x7e]{1,250}>/g) ?? []).slice(-20);

export class Mail {
  readonly #account: Account;
  readonly #zone: string;
  constructor(account: Account, zone: string) { this.#account = account; this.#zone = zone; }

  /** O endereço da própria conta. */
  async own(signal?: AbortSignal): Promise<string> {
    return (await this.#account.get<{ emailAddress: string }>(`${this.#account.hosts.mail}/profile`, {}, signal)).emailAddress;
  }

  async search(query: string, limit: number, signal?: AbortSignal): Promise<{ messages: readonly Summary[]; more: boolean }> {
    const { ids, more } = await this.find(query, limit, signal);
    return { messages: await Promise.all(ids.map(async (id) => (await this.summary(id, signal)).summary)), more };
  }

  /** Só os ids, sem ler nenhum. */
  async find(query: string, limit: number, signal?: AbortSignal): Promise<{ ids: readonly string[]; more: boolean }> {
    const found = await this.#account.get<{ messages?: Array<{ id: string }>; nextPageToken?: string }>(`${this.#account.hosts.mail}/messages`, { q: query, maxResults: limit }, signal);
    return { ids: (found.messages ?? []).map(({ id }) => id), more: found.nextPageToken !== undefined };
  }

  async summary(id: string, signal?: AbortSignal): Promise<{ summary: Summary; received: Date }> {
    const message = await this.#get(id, { format: "metadata", metadataHeaders: ["From", "Subject"] }, signal);
    return { summary: this.#summary(message), received: new Date(Number(message.internalDate ?? 0)) };
  }

  async read(id: string, signal?: AbortSignal) {
    const message = await this.#get(id, { format: "full" }, signal);
    const text = message.payload ? textOf(message.payload) : "";
    const attachments = message.payload ? walk(message.payload).flatMap((part) => (part.filename ? [part.filename.slice(0, 200)] : [])).slice(0, 30) : [];
    const { preview: _, unread: __, ...summary } = this.#summary(message);
    return {
      ...summary,
      to: header(message.payload, "to").slice(0, 500),
      cc: header(message.payload, "cc").slice(0, 500) || undefined,
      text: text.slice(0, MAX_TEXT),
      cut: text.length > MAX_TEXT ? "O texto continua, mas só veio o começo." : undefined,
      attachments: attachments.length ? attachments : undefined,
    };
  }

  /** Uma falha a meio não se repete sozinha: podia enviar duas vezes. */
  async send(draft: Draft, signal?: AbortSignal): Promise<void> {
    let original: Message | undefined;
    if (draft.reply_to) original = await this.#get(draft.reply_to, { format: "metadata", metadataHeaders: ["Message-ID", "References"] }, signal);
    const id = messageIds(header(original?.payload, "message-id"))[0];
    const raw = compose(draft, id ? { id, references: messageIds(header(original?.payload, "references")).join("\r\n ") } : undefined);
    try {
      await this.#account.post(`${this.#account.hosts.mail}/messages/send`, {
        raw: Buffer.from(raw).toString("base64url"), ...(original ? { threadId: original.threadId } : {}),
      });
    } catch (error) {
      if (error instanceof GoogleError && (error.status === 0 || error.status >= 500)) {
        throw new Error("O Google não confirmou o envio. Não envie de novo: peça à pessoa para ver a pasta Enviados.");
      }
      throw error;
    }
  }

  async #get(id: string, query: Record<string, string | readonly string[]>, signal: AbortSignal | undefined): Promise<Message> {
    if (!ID.test(id)) throw new Error("Esse id não é de um e-mail. Procure primeiro com astro_mail_search.");
    return this.#account.get<Message>(`${this.#account.hosts.mail}/messages/${id}`, query, signal);
  }

  #summary(message: Message): Summary {
    return {
      id: message.id,
      from: header(message.payload, "from").slice(0, 300),
      subject: header(message.payload, "subject").slice(0, 300) || "(sem assunto)",
      date: at(new Date(Number(message.internalDate ?? 0)), this.#zone),
      preview: (message.snippet ?? "").replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, entity),
      unread: message.labelIds?.includes("UNREAD") ? true : undefined,
    };
  }
}
