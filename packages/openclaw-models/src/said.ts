const MAX = 200;

/**
 * O que a pessoa escreveu, para o distinguir do que o OpenClaw e os plugins juntam antes: a memória,
 * as horas, a agenda. Depois de reiniciar não conhece as mensagens antigas, e essas ficam como estão.
 */
export class Said {
  readonly #texts = new Set<string>();

  note(text: string | undefined): void {
    const said = text?.trim();
    if (!said) return;
    this.#texts.delete(said);
    this.#texts.add(said);
    if (this.#texts.size > MAX) this.#texts.delete(this.#texts.values().next().value!);
  }

  /** As palavras da pessoa nesta mensagem, ou nada se não as conhece. */
  find(message: string): string | undefined {
    const body = message.trimEnd();
    let found: string | undefined;
    for (const text of this.#texts) {
      if (text.length > (found?.length ?? 0) && body.endsWith(text) && /^$|\s$/.test(body.slice(0, -text.length))) found = text;
    }
    return found;
  }
}
