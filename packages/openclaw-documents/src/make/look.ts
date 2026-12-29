import type { Cell } from "./blocks.ts";

export interface About { readonly title: string }

/** Com tantas colunas, a folha deita-se. */
export const LANDSCAPE_FROM = 7;

/** Que parte da largura leva cada coluna, pelo texto que tem. Nenhuma fica esmagada nem com tudo. */
export function shares(rows: ReadonlyArray<readonly Cell[]>): number[] {
  const wanted = rows[0]!.map((_, c) => {
    const lengths = rows.map((row) => row[c]!.text.split("\n").reduce((most, line) => Math.max(most, line.length), 0));
    const word = Math.max(...rows.map((row) => row[c]!.text.split(/\s+/).reduce((most, one) => Math.max(most, one.length), 0)));
    return Math.max(6, Math.min(word, 24), Math.min(45, Math.max(...lengths)));
  });
  const total = wanted.reduce((sum, one) => sum + one, 0);
  return wanted.map((one) => one / total);
}
