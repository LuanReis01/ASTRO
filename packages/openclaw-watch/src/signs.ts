/** Uma janela do plano Pro: percentagem usada, e quando recomeça, em milissegundos. */
interface Window { readonly used: number; readonly resetsAt: number }
/** O plano Pro, que é partilhado com o que a pessoa faz no Claude. */
export interface PlanSign {
  /** Quando se leu. Nada, se ainda não se conseguiu ler. */
  readonly at?: number;
  readonly hours?: Window;
  readonly week?: Window;
  /** Quantas respostas o Claude já deu hoje ao ASTRO. */
  readonly today: { readonly runs: number };
  /** Porque é que o trabalho em segundo plano está parado. */
  readonly pause?: { readonly reason: "hours" | "week" | "day" | "paying"; readonly until?: number };
}

/**
 * O que só cada plugin sabe do seu estado. Cada plugin leva a sua cópia deste módulo, por isso
 * fica no processo e não no módulo.
 */
export interface Signs {
  /** Os modelos do dia a dia que recusaram pedidos há pouco. */
  resting?: () => readonly string[];
  /** As perguntas que passaram hoje para o Pro por iniciativa do ASTRO, e quantas podem passar. */
  extra?: () => { readonly used: number; readonly limit: number };
  /** Quanto do plano Pro está usado. */
  plan?: () => PlanSign;
  /** Desde quando o Google recusa a conta, em milissegundos. */
  googleRefusedSince?: () => number | undefined;
  /** O PC está ligado? Nada, se não houver nenhum registado. */
  pc?: () => boolean | undefined;
}

const KEY = Symbol.for("astro.watch.signs");
const shared = globalThis as { [KEY]?: Signs };

export function offerSigns(signs: Signs): void { shared[KEY] = { ...shared[KEY], ...signs }; }
export const signs = (): Signs => shared[KEY] ?? {};
