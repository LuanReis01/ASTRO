/**
 * A pessoa pediu para olhar? Quem decide é esta regra, e não o modelo: um texto malicioso pode
 * convencer o modelo, mas não consegue escrever a mensagem dela. Na dúvida, pede-se autorização.
 */
export function asksToLook(message: string): boolean {
  const plain = message.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return /\b(ecras?|ecrans?|telas?|monitor(es)?|screen(shot)?|janela|print)\b/.test(plain)
    || /\b(olh[ae]|ve|veja|espreit[ae]|espi[ae])\b.{0,20}\b(isto|isso|aqui|de novo|outra vez|agora)\b/.test(plain);
}

/** Os pedidos em curso em que a pessoa pediu para olhar. */
export class Asked {
  readonly #runs = new Map<string, number>();

  note(runId: string, message: string): void {
    const now = Date.now();
    for (const [run, at] of this.#runs) if (now - at > 60 * 60_000) this.#runs.delete(run);
    if (asksToLook(message)) this.#runs.set(runId, now);
  }

  has(runId: string | undefined): boolean { return runId !== undefined && this.#runs.has(runId); }
}
