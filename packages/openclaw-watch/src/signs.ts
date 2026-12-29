/**
 * O que só cada plugin sabe do seu estado. Cada plugin leva a sua cópia deste módulo, por isso
 * fica no processo e não no módulo.
 */
export interface Signs {
  /** Os modelos do dia a dia que recusaram pedidos há pouco. */
  resting?: () => readonly string[];
  /** As perguntas que passaram hoje para o Pro por iniciativa do ASTRO, e quantas podem passar. */
  extra?: () => { readonly used: number; readonly limit: number };
  /** Desde quando o Google recusa a conta, em milissegundos. */
  googleRefusedSince?: () => number | undefined;
  /** O PC está ligado? Nada, se não houver nenhum registado. */
  pc?: () => boolean | undefined;
}

const KEY = Symbol.for("astro.watch.signs");
const shared = globalThis as { [KEY]?: Signs };

export function offerSigns(signs: Signs): void { shared[KEY] = { ...shared[KEY], ...signs }; }
export const signs = (): Signs => shared[KEY] ?? {};
