interface Part { readonly type: string; readonly text?: string }
interface Message { readonly role: string; readonly content?: string | readonly Part[]; readonly stopReason?: string }
interface Asked { readonly session: string; readonly words: string; acted: boolean; failed: boolean }

const textOf = ({ content }: Message) => typeof content === "string" ? content : (content ?? []).map((part) => part.text ?? "").join("\n");
const MAX = 100;

/**
 * Acompanha as perguntas que o ASTRO passou para o Pro por iniciativa própria, para saber se ele recusou.
 * O OpenClaw 2026.11.35 não diz nada em `model_call_ended` quando o modelo corre pelo Claude Code: só se vê
 * no fim da tentativa (`agent_end`) e em haver, na mesma volta, um segundo modelo a tentar.
 */
export class Handover {
  readonly #runs = new Map<string, Asked>();
  readonly #untouched = new Set<string>();

  asked(run: string, session: string, words: string): void {
    this.#runs.set(run, { session, words, acted: false, failed: false });
    if (this.#runs.size > MAX) this.#runs.delete(this.#runs.keys().next().value!);
  }
  /** Usou uma ferramenta nesta conversa. */
  acted(session: string): void {
    for (const asked of this.#runs.values()) if (asked.session === session) asked.acted = true;
  }
  /** Começou outro modelo na mesma volta: o Pro recusou. Quando é a pessoa que pára a resposta, não começa nenhum. */
  moved(run: string | undefined): boolean {
    if (run === undefined || !this.#runs.get(run)?.failed) return false;
    return this.#runs.delete(run);
  }
  /** Acabou uma tentativa. Diz se o Pro respondeu ou recusou, quando já se sabe. */
  ended(run: string | undefined, success: boolean): "answered" | "refused" | undefined {
    // O Haiku, última reserva, também corre pelo Claude Code e só aparece aqui.
    if (this.moved(run)) return "refused";
    const asked = run === undefined ? undefined : this.#runs.get(run);
    if (!asked) return undefined;
    if (success) { this.#runs.delete(run!); return "answered"; }
    asked.failed = true;
    if (asked.acted) return undefined;
    this.#untouched.add(asked.words);
    if (this.#untouched.size > MAX) this.#untouched.delete(this.#untouched.values().next().value!);
    return undefined;
  }

  /**
   * Tira a recusa do que o gratuito recebe. Já depois daqui, o OpenClaw trocava-a por "[This turn failed… Do not
   * redo…]", e o gratuito lia isso em vez da pergunta limpa. Se o Claude chegou a usar uma ferramenta, fica:
   * pode já ter feito alguma coisa.
   */
  clean<T extends { readonly messages: readonly Message[] }>(request: T): T {
    if (this.#untouched.size === 0) return request;
    let fresh = false;
    const messages = request.messages.filter((message) => {
      // Vale até à mensagem seguinte da pessoa. O contexto do OpenClaw também vem como "user".
      if (message.role === "user" && !textOf(message).startsWith("OpenClaw runtime context:")) fresh = [...this.#untouched].some((words) => textOf(message).includes(words));
      return !(fresh && message.role === "assistant" && message.stopReason === "error");
    });
    return messages.length === request.messages.length ? request : { ...request, messages };
  }
}
