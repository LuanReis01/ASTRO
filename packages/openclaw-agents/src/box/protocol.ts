/** O que o Gateway e a oficina dizem um ao outro: uma linha de JSON para cada lado. */
export const LANGUAGES = ["python", "javascript"] as const;
export type Language = (typeof LANGUAGES)[number];

export interface Job {
  readonly language: Language;
  readonly code: string;
  /** O que o programa lê do teclado. */
  readonly input?: string | undefined;
  /** Ficheiros de texto, na pasta do programa. */
  readonly files?: ReadonlyArray<{ readonly name: string; readonly text: string }> | undefined;
}
export type Outcome =
  | { readonly ran: true; readonly ok: boolean; readonly output: string; readonly errors: string; readonly ended?: "time" | "memory" | "output" }
  /** A oficina não está fechada como devia, ou não percebeu o pedido. */
  | { readonly ran: false; readonly reason: string };

/** Um pedido inteiro, com os ficheiros. */
export const MOST_REQUEST = 12_000_000;
export const MOST_ANSWER = 400_000;
export const RUN_MS = 30_000;
