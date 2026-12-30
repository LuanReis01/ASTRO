/** Por que é que o trabalho sem ninguém à espera está parado, e até quando, em milissegundos. */
export interface Pause {
  /** hours: a janela de 5 horas. week: a semana. day: o máximo por dia do ASTRO. paying: já se usam créditos pagos. */
  readonly reason: "hours" | "week" | "day" | "paying";
  readonly until?: number;
}

export interface Plan {
  /** Pode começar mais um passo de um trabalho em segundo plano? Nada, se puder. */
  pause(): Promise<Pause | undefined>;
  /** O mesmo com o que já se sabe, para mostrar. */
  paused(): Pause | undefined;
  /** Quanto gastou esta conversa, em tokens equivalentes (ver usage.ts). Só se lê uma vez. */
  spent(sessionKey: string): Promise<number>;
}

/** O que distingue as conversas dos trabalhos que correm sem ninguém à espera. */
export const BACKGROUND = ":subagent:astro-fundo-";

/** Cada plugin leva a sua cópia deste módulo, por isso fica no processo e não no módulo. */
const KEY = Symbol.for("astro.models.plan");
const shared = globalThis as { [KEY]?: Plan | undefined };

export function offerPlan(plan: Plan): void { shared[KEY] = plan; }
/** Nada, se o Claude não estiver ligado. */
export const askPlan = (): Plan | undefined => shared[KEY];
