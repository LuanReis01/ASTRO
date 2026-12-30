import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { DocumentInfo } from "./bridge.ts";
import type { MadeFormat } from "./make.ts";
import { openOffice } from "./office.ts";
import { openPdf } from "./pdf.ts";

/** Um PDF, um Word ou uma planilha. */
export const MAX_FILE = 20 * 1024 * 1024;
/** A página encolhe as fotos antes de as enviar. */
export const MAX_PHOTO = 4 * 1024 * 1024;
const MAX_TOTAL = 500 * 1024 * 1024;
const DAY = 86_400_000;
const KEEP_MS = 30 * DAY;
/** O que se escolheu e não se chegou a enviar. */
const KEEP_UNSENT_MS = DAY;
/** O que o ASTRO fez é trabalho da pessoa, e ocupa pouco. */
const KEEP_MADE_MS = 365 * DAY;

export type Refusal = "type" | "old" | "size" | "password" | "damaged";
export class RefusedFile extends Error {
  readonly reason: Refusal;
  constructor(reason: Refusal) {
    super(`ficheiro recusado: ${reason}`);
    this.reason = reason;
  }
}

export interface Stored extends DocumentInfo {
  readonly mimeType: string;
  readonly size: number;
  readonly at: number;
  /** Só depois de enviado numa mensagem. */
  readonly sessionKey?: string;
  readonly sendId?: string;
  readonly sentAt?: number;
  /** Só nos que o ASTRO foi buscar, como o anexo de um e-mail. */
  readonly from?: string;
  /** Lugar entre os documentos da mesma mensagem. */
  readonly place?: number;
  /** Só nos que o ASTRO fez. */
  readonly made?: {
    /** A resposta em que foi feito. */
    readonly runId?: string;
    readonly version: number;
    /** O id da primeira versão. */
    readonly root: string;
  };
}

export interface NewFile {
  readonly title: string;
  readonly format: MadeFormat;
  readonly bytes: Uint8Array;
  /** O Markdown de que saiu. É o que se lê e o que se altera. */
  readonly source: string;
  /** O mesmo com as contas feitas, para a página mostrar. */
  readonly shown: string;
  readonly sessionKey: string;
  readonly runId?: string | undefined;
  /** O documento de que este é a versão seguinte. */
  readonly previous?: Stored | undefined;
}

const OFFICE = "application/vnd.openxmlformats-officedocument";
const FORMATS: Readonly<Record<MadeFormat, readonly [extension: string, mimeType: string]>> = {
  word: ["docx", `${OFFICE}.wordprocessingml.document`],
  excel: ["xlsx", `${OFFICE}.spreadsheetml.sheet`],
  pdf: ["pdf", "application/pdf"],
};
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const starts = (bytes: Buffer, ...head: number[]) => head.every((byte, i) => bytes[i] === byte);

/** O tipo sai do conteúdo, e não do nome nem do que o navegador diz. */
function typeOf(bytes: Buffer): string | undefined {
  if (starts(bytes, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(bytes, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  // A norma deixa haver lixo antes do cabeçalho.
  if (bytes.subarray(0, 1024).includes("%PDF-")) return "application/pdf";
  if (starts(bytes, 0x50, 0x4b, 0x03, 0x04)) return "application/zip";
  return undefined;
}

/** O formato de antes de 2007. Um Word ou Excel novo com senha também vem dentro dele. */
const isOld = (bytes: Buffer) => starts(bytes, 0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
const LOCKED = Buffer.from("EncryptedPackage", "utf16le");

/** O nome vai para o pedido ao modelo e foi outra pessoa que o pode ter escolhido: fica curto e sem sinais. */
export function cleanName(name: string): string {
  const plain = name.normalize("NFC").replace(/[^\p{L}\p{M}\p{N} ._()-]+/gu, " ").replace(/\s+/g, " ").trim();
  if (plain.length <= 80) return plain || "sem nome";
  const dot = plain.lastIndexOf(".");
  const end = dot > 0 && plain.length - dot <= 6 ? plain.slice(dot) : "";
  return `${plain.slice(0, 79 - end.length).trim()}…${end}`;
}

/** Os documentos, cada um na sua pasta: o ficheiro como veio e o que se sabe dele. */
export class Shelf {
  readonly #dir: string;
  readonly #now: () => number;
  readonly #all = new Map<string, Stored>();

  constructor(dir: string, now: () => number = Date.now) {
    this.#dir = dir;
    this.#now = now;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    for (const id of readdirSync(dir)) {
      try {
        this.#all.set(id, JSON.parse(readFileSync(join(dir, id, "sobre.json"), "utf8")) as Stored);
      } catch {
        // Ficou a meio de ser guardado.
        rmSync(join(dir, id), { recursive: true, force: true });
      }
    }
    this.tidy();
  }

  /** `fetched` é o que o ASTRO foi buscar: já entra na conversa, sem uma mensagem da pessoa que o leve. */
  async add(name: string, bytes: Buffer, fetched?: { readonly sessionKey: string; readonly from: string }): Promise<Stored> {
    if (isOld(bytes)) throw new RefusedFile(bytes.includes(LOCKED) ? "password" : "old");
    let mimeType = typeOf(bytes);
    if (!mimeType) throw new RefusedFile("type");
    let kind: Stored["kind"] = mimeType === "application/pdf" ? "pdf" : "photo";
    if (bytes.length > (mimeType.startsWith("image/") ? MAX_PHOTO : MAX_FILE)) throw new RefusedFile("size");
    let pages = 1;
    if (mimeType === "application/zip") {
      const opened = await openOffice(bytes);
      if (!opened.ok) throw new RefusedFile(opened.reason);
      kind = opened.kind;
      mimeType = FORMATS[opened.kind][1];
      pages = opened.parts.length;
    } else if (kind === "pdf") {
      const opened = await openPdf({ bytes });
      if (!opened.ok) throw new RefusedFile(opened.reason);
      if (opened.pages < 1) throw new RefusedFile("damaged");
      pages = opened.pages;
    }
    const id = randomBytes(6).toString("hex");
    const stored: Stored = { id, name: cleanName(name), kind, pages, mimeType, size: bytes.length, at: this.#now(), ...(fetched && { ...fetched, sentAt: this.#now() }) };
    mkdirSync(join(this.#dir, id), { mode: 0o700 });
    writeFileSync(join(this.#dir, id, "ficheiro"), bytes, { mode: 0o600 });
    this.#save(stored);
    this.tidy();
    return stored;
  }

  /** Cada alteração é um ficheiro novo, para a pessoa poder voltar ao anterior. */
  addMade({ title, format, bytes, source, shown, sessionKey, runId, previous }: NewFile): Stored {
    const id = randomBytes(6).toString("hex");
    const [extension, mimeType] = FORMATS[format];
    const now = this.#now();
    const stored: Stored = {
      id, name: cleanName(`${title.replace(/\.(?:docx?|xlsx?|pdf)$/i, "")}.${extension}`), kind: format, pages: 1, mimeType, size: bytes.length, at: now, sessionKey, sentAt: now,
      made: { ...(runId !== undefined && { runId }), version: (previous?.made?.version ?? 0) + 1, root: previous?.made?.root ?? id },
    };
    const dir = join(this.#dir, id);
    mkdirSync(dir, { mode: 0o700 });
    writeFileSync(join(dir, "ficheiro"), bytes, { mode: 0o600 });
    writeFileSync(join(dir, "fonte.md"), source, { mode: 0o600 });
    writeFileSync(join(dir, "mostra.md"), shown, { mode: 0o600 });
    this.#save(stored);
    this.tidy();
    return stored;
  }
  /** O texto de um documento feito pelo ASTRO. */
  source(id: string): Promise<string> { return readFile(join(this.#dir, id, "fonte.md"), "utf8"); }
  shown(id: string): Promise<string> { return readFile(join(this.#dir, id, "mostra.md"), "utf8"); }

  /** Os que o ASTRO fez, só na última versão, do mais recente para o mais antigo. */
  made(): Stored[] {
    const last = new Map<string, Stored>();
    for (const doc of this.#all.values()) if (doc.made && doc.made.version > (last.get(doc.made.root)?.made?.version ?? 0)) last.set(doc.made.root, doc);
    return [...last.values()].sort((a, b) => b.at - a.at);
  }
  /** Pelo id ou por parte do nome, em qualquer conversa: "a planilha das despesas de ontem". Uma versão antiga leva à última. */
  findMade(wanted: string): Stored | undefined {
    const root = this.#all.get(wanted)?.made?.root;
    const text = plain(wanted).trim();
    const made = this.made();
    return made.find((doc) => doc.made!.root === root) ?? (text.length < 3 ? undefined : made.find((doc) => plain(doc.name).includes(text)));
  }
  /** Desfazer: a versão anterior volta a ser a última. */
  undo(id: string): void { if (this.#all.get(id)?.made) this.#remove(id); }

  /** O que serve para sair daqui: um documento desta conversa, ou um que o ASTRO fez. Um id tem de ser exato; um nome, só parecido. */
  find(sessionKey: string, wanted: string, exact = false): Stored | undefined {
    const own = this.#all.get(wanted);
    if (own && (exact || !own.made)) return own.made || own.sessionKey === sessionKey ? own : undefined;
    if (exact) return undefined;
    const text = plain(wanted).trim();
    const made = this.findMade(wanted);
    const here = own || text.length < 3 ? [] : this.of(sessionKey).filter((doc) => !doc.made && plain(doc.name).includes(text));
    return [...here, ...(made ? [made] : [])].sort((a, b) => b.at - a.at)[0];
  }

  /** Todos, do mais recente para o mais antigo. */
  all(): Stored[] { return [...this.#all.values()].sort((a, b) => b.at - a.at); }
  clear(): void { for (const id of [...this.#all.keys()]) this.#remove(id); }

  get(id: string): Stored | undefined { return this.#all.get(id); }
  bytes(id: string): Promise<Buffer> { return readFile(join(this.#dir, id, "ficheiro")); }

  /** Pela ordem em que a pessoa os pôs, e não pela que acabaram de chegar. */
  of(sessionKey: string): Stored[] {
    return [...this.#all.values()].filter((doc) => doc.sessionKey === sessionKey).sort((a, b) => (a.sentAt ?? 0) - (b.sentAt ?? 0) || (a.place ?? 0) - (b.place ?? 0));
  }

  /** Esta mensagem levou documentos? */
  sent(sendId: string): boolean { return [...this.#all.values()].some((doc) => doc.sendId === sendId); }

  /** Prende documentos à mensagem que os leva. Um que já foi noutra mensagem não muda de conversa. */
  attach(ids: readonly string[], sessionKey: string, sendId: string): boolean {
    const docs = ids.map((id) => this.#all.get(id));
    if (docs.some((doc) => !doc || doc.made || doc.from !== undefined || (doc.sendId !== undefined && (doc.sendId !== sendId || doc.sessionKey !== sessionKey)))) return false;
    const sentAt = docs[0]?.sentAt ?? this.#now();
    docs.forEach((doc, place) => this.#save({ ...doc!, sessionKey, sendId, sentAt, place }));
    return true;
  }

  /** Só o que ainda não foi enviado. */
  discard(id: string): void { const doc = this.#all.get(id); if (doc && doc.sendId === undefined && !doc.made && doc.from === undefined) this.#remove(id); }

  /** Apaga o que passou do prazo e, se ainda assim ocupar demais, os mais antigos. */
  tidy(): void {
    const now = this.#now();
    let total = 0;
    for (const doc of [...this.#all.values()].sort((a, b) => b.at - a.at)) {
      total += doc.size;
      if (now - doc.at > (doc.made ? KEEP_MADE_MS : doc.sendId === undefined && doc.from === undefined ? KEEP_UNSENT_MS : KEEP_MS) || total > MAX_TOTAL) this.#remove(doc.id);
    }
  }

  #save(doc: Stored): void {
    const file = join(this.#dir, doc.id, "sobre.json");
    writeFileSync(`${file}.novo`, JSON.stringify(doc), { mode: 0o600 });
    renameSync(`${file}.novo`, file);
    this.#all.set(doc.id, doc);
  }

  #remove(id: string): void {
    this.#all.delete(id);
    if (/^[0-9a-f]{12}$/.test(id) && existsSync(join(this.#dir, id))) rmSync(join(this.#dir, id), { recursive: true });
  }
}
