import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** Quanto tempo o PC fica à espera de uma ordem antes de voltar a perguntar. */
export const HOLD_MS = 25_000;
/** Entre duas perguntas passa um instante. Mais do que isto sem perguntar, está desligado. */
const GRACE_MS = 8_000;

export interface Order { readonly id: string; readonly action: string; readonly params: Readonly<Record<string, unknown>> }
/** O que o PC responde a uma ordem. */
export interface Answer { readonly id: string; readonly ok: boolean; readonly result?: unknown; readonly error?: string }

interface Computer { readonly name: string; readonly keyHash: string; readonly since: string }
interface Pending { readonly order: Order; sent: boolean; readonly finish: (answer: Answer) => void }

export class PcOff extends Error {}

const hash = (key: string) => createHash("sha256").update(key).digest("hex");

/** O PC registado e as ordens à espera dele. Só há um: registar outro substitui-o. */
export class Hub {
  readonly #file: string;
  readonly #hold: number;
  #computer: Computer | undefined;
  #seen = 0;
  #waiting: ((order: Order | undefined) => void) | undefined;
  readonly #pending = new Map<string, Pending>();

  constructor(file: string, hold = HOLD_MS) {
    this.#file = file;
    this.#hold = hold;
    try {
      this.#computer = JSON.parse(readFileSync(file, "utf8")) as Computer;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }

  get name(): string | undefined { return this.#computer?.name; }
  /** Muda quando se regista outro PC, ou o mesmo outra vez. */
  get since(): string | undefined { return this.#computer?.since; }
  get lastSeen(): Date | undefined { return this.#seen ? new Date(this.#seen) : undefined; }
  get online(): boolean { return this.#waiting !== undefined || Date.now() - this.#seen < GRACE_MS; }

  /** Dá ao PC a sua chave. Aqui só fica a impressão digital dela. */
  register(name: string): string {
    const key = randomBytes(32).toString("base64url");
    this.#save({ name, keyHash: hash(key), since: new Date().toISOString() });
    this.#leave();
    return key;
  }

  knows(key: string): boolean {
    if (!this.#computer) return false;
    return timingSafeEqual(Buffer.from(hash(key), "hex"), Buffer.from(this.#computer.keyHash, "hex"));
  }

  /** Ainda há alguém à espera desta ordem? O PC pergunta-o durante uma tarefa demorada. */
  wanted(id: string): boolean {
    this.#seen = Date.now();
    return this.#pending.has(id);
  }

  /** O PC entrega o que fez e vai suspender ou desligar. */
  leave(answer: Answer | undefined): void {
    if (answer) this.#pending.get(answer.id)?.finish(answer);
    this.#leave();
  }

  /** O PC entrega o que fez e espera pela próxima ordem. */
  next(answer: Answer | undefined, gone: AbortSignal): Promise<Order | undefined> {
    this.#seen = Date.now();
    if (answer) this.#pending.get(answer.id)?.finish(answer);
    // Uma ligação nova substitui a anterior, que pode ter ficado pendurada quando a rede caiu.
    this.#waiting?.(undefined);
    return new Promise((ok) => {
      const end = (order: Order | undefined) => {
        clearTimeout(timer);
        gone.removeEventListener("abort", left);
        if (this.#waiting === end) this.#waiting = undefined;
        this.#seen = Date.now();
        ok(order);
      };
      const left = () => end(undefined);
      const timer = setTimeout(left, this.#hold);
      gone.addEventListener("abort", left);
      this.#waiting = end;
      if (gone.aborted) left();
      else this.#hand();
    });
  }

  /** Manda uma ordem e espera pelo resultado. Nada fica guardado para quando o PC voltar. */
  call(action: string, params: Readonly<Record<string, unknown>>, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
    if (!this.online) return Promise.reject(new PcOff("O PC está desligado, suspenso ou sem o agente aberto."));
    return new Promise((ok, fail) => {
      const order = { id: randomUUID(), action, params };
      const end = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", stopped);
        this.#pending.delete(order.id);
      };
      const lost = (reason: string) => {
        const { sent } = this.#pending.get(order.id) ?? { sent: false };
        end();
        fail(sent ? new Error(`${reason} O PC já tinha recebido a ordem: pode tê-la cumprido.`) : new PcOff(`${reason} O PC não chegou a receber a ordem.`));
      };
      const stopped = () => lost("Pedido interrompido.");
      const timer = setTimeout(() => lost("O PC não respondeu a tempo."), timeoutMs);
      this.#pending.set(order.id, {
        order, sent: false,
        finish: (answer) => {
          end();
          if (answer.ok) ok(answer.result);
          else fail(new Error(answer.error ?? "O PC não conseguiu."));
        },
      });
      signal?.addEventListener("abort", stopped);
      if (signal?.aborted) stopped();
      else this.#hand();
    });
  }

  #hand(): void {
    if (!this.#waiting) return;
    const next = [...this.#pending.values()].find(({ sent }) => !sent);
    if (!next) return;
    next.sent = true;
    this.#waiting(next.order);
  }

  #leave(): void {
    this.#waiting?.(undefined);
    this.#seen = 0;
  }

  #save(computer: Computer): void {
    mkdirSync(dirname(this.#file), { recursive: true, mode: 0o700 });
    writeFileSync(`${this.#file}.novo`, JSON.stringify(computer), { mode: 0o600 });
    renameSync(`${this.#file}.novo`, this.#file);
    this.#computer = computer;
  }
}
