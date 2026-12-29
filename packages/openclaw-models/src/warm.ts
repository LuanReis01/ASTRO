import { randomUUID } from "node:crypto";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";

/** Parado este tempo, o pedido seguinte demorava segundos a ser preparado. */
export const IDLE_MS = 15 * 60_000;
const WAIT_MS = 60_000;
/** Sempre a mesma: se o serviço parar a meio e ela ficar por apagar, apaga-a a vez seguinte. */
const KEY = "agent:main:subagent:aquecer";
/** O Gateway ou a base de dados dele ainda estão a abrir: não é uma avaria, e daqui a pouco já dá. */
const OPENING = /unavailable during gateway startup|has not completed startup inspection/;

type Subagent = Pick<OpenClawPluginApi["runtime"]["subagent"], "run" | "waitForRun" | "deleteSession">;

/**
 * Prepara um pedido até à porta do modelo e para aí, numa conversa que se apaga logo. Depois de arrancar ou
 * de muito tempo parado, é isto que torna rápido o primeiro pedido da pessoa. Não gasta a quota.
 */
export class Warm {
  readonly #subagent: Subagent;
  readonly #now: () => number;
  #last = -Infinity;

  constructor(subagent: Subagent, now: () => number = Date.now) {
    this.#subagent = subagent;
    this.#now = now;
  }

  /** É um destes pedidos, que não pode chegar ao modelo? */
  has(sessionKey: string | undefined): boolean { return sessionKey === KEY; }

  /** Houve um pedido a sério. */
  used(): void { this.#last = this.#now(); }

  /** Devolve quanto demorou, ou nada se não era preciso ou se o Gateway ainda está a abrir: aí a próxima vez tenta de novo. */
  async run(): Promise<number | undefined> {
    const start = this.#now();
    if (start - this.#last < IDLE_MS) return undefined;
    this.#last = start;
    try {
      const { runId } = await this.#subagent.run({ sessionKey: KEY, message: "Aquecer.", deliver: false, idempotencyKey: randomUUID() });
      await this.#subagent.waitForRun({ runId, timeoutMs: WAIT_MS });
      return this.#now() - start;
    } catch (error) {
      if (!OPENING.test(String(error))) throw error;
      // Se entretanto a pessoa fez um pedido, já não é preciso.
      if (this.#last === start) this.#last = -Infinity;
      return undefined;
    } finally {
      // Com a base de dados ainda a abrir, apagar falha pela mesma razão, e a conversa nem chegou a existir.
      await this.#subagent.deleteSession({ sessionKey: KEY }).catch((error: unknown) => { if (!OPENING.test(String(error))) throw error; });
    }
  }
}
