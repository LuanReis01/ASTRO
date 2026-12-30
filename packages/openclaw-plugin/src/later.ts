import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { isTalk } from "@astro/policy";
import { readJson, writeJson } from "./file.ts";

/** Um pedido a que ninguém respondeu, à espera de decisão. */
export interface Later {
  readonly id: string;
  readonly toolName: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly sessionKey: string;
  readonly level: 1 | 2 | 3;
  readonly askedAt: number;
}

/** O que se decidiu depois, para o modelo saber na próxima mensagem dessa conversa. */
export interface Decided { readonly sessionKey: string; readonly text: string; readonly at: number }

interface Saved { readonly waiting: readonly Later[]; readonly decided: readonly Decided[] }

const KEEP_MS = 7 * 24 * 60 * 60_000;
const MOST = 20;

/** A lista "Por autorizar". Vive num ficheiro só do serviço, porque pode ter o texto de um e-mail. */
export class LaterList {
  readonly #path: string;
  readonly #now: () => number;

  constructor(path: string, now: () => number = Date.now) {
    this.#path = path;
    this.#now = now;
  }

  #read(): Saved {
    const { waiting = [], decided = [] } = readJson<Partial<Saved>>(this.#path) ?? {};
    const since = this.#now() - KEEP_MS;
    return { waiting: waiting.filter(({ askedAt, sessionKey }) => askedAt > since && isTalk(sessionKey)), decided: decided.filter(({ at }) => at > since) };
  }

  all(): readonly Later[] { return this.#read().waiting; }

  /** O mesmo pedido outra vez toma o lugar do anterior. */
  add(request: Omit<Later, "id" | "askedAt">): void {
    const { waiting, decided } = this.#read();
    const others = waiting.filter(({ toolName, params, sessionKey }) =>
      !isDeepStrictEqual({ toolName, params, sessionKey }, { toolName: request.toolName, params: request.params, sessionKey: request.sessionKey }));
    writeJson(this.#path, { waiting: [...others, { ...request, id: randomUUID(), askedAt: this.#now() }].slice(-MOST), decided });
  }

  get(id: unknown): Later | undefined { return this.all().find((one) => one.id === id); }

  /** Tira o pedido da lista. Falso se já lá não estava: outro aparelho decidiu primeiro. */
  take(id: string): boolean {
    const { waiting, decided } = this.#read();
    const rest = waiting.filter((one) => one.id !== id);
    if (rest.length === waiting.length) return false;
    writeJson(this.#path, { waiting: rest, decided });
    return true;
  }

  clear(): void { writeJson(this.#path, { waiting: [], decided: [] }); }

  note(sessionKey: string, text: string): void {
    const { waiting, decided } = this.#read();
    writeJson(this.#path, { waiting, decided: [...decided, { sessionKey, text, at: this.#now() }].slice(-MOST) });
  }

  /** O que se decidiu desta conversa e o modelo ainda não sabe. Só se diz uma vez. */
  news(sessionKey: string): string[] {
    const { waiting, decided } = this.#read();
    const mine = decided.filter((one) => one.sessionKey === sessionKey);
    if (mine.length) writeJson(this.#path, { waiting, decided: decided.filter((one) => one.sessionKey !== sessionKey) });
    return mine.map(({ text }) => text);
  }
}
