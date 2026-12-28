/** Durante este tempo, "todas" ou "a segunda" ainda é sobre as propostas. */
const STILL_MS = 10 * 60_000;
const ABOUT = /novidade|melhoria|melhor(?:ar|e)(?![a-z])|propost|aprov|recus|rejeit/;

export const HOW_TO_DECIDE = "Se o usuário quiser uma, várias ou todas, chame approve já, uma vez para cada uma, com o número e o título. "
  + "A autorização aparece na tela dele. Sem essa chamada nada fica registrado: nunca diga que registrou.";

/** Sabe se a pessoa está a falar das melhorias, para só gastar o pedido com instruções quando servem. */
export class Talk {
  readonly #last = new Map<string, number>();

  about(sessionKey: string, message: string, now = Date.now()): boolean {
    const text = message.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    if (ABOUT.test(text)) this.#last.set(sessionKey, now);
    for (const [key, at] of this.#last) if (now - at > STILL_MS) this.#last.delete(key);
    return this.#last.has(sessionKey);
  }
}

/** Só os números: o texto das propostas vem de fora e só entra quando o modelo as lê. */
export function hintFor(waiting: readonly number[], about: boolean): string | undefined {
  if (waiting.length === 0) {
    return about ? "Não há melhorias do ASTRO à espera de decisão. Se o usuário quiser novidades do ASTRO, procure com astro_improvements e action search." : undefined;
  }
  const numbers = `Melhorias do ASTRO à espera da decisão do usuário: ${waiting.join(", ")}.`;
  return about
    ? `${numbers} Se ele perguntar por novidades ou por elas, chame astro_improvements com action list antes de responder, mesmo que não siga notícias. ${HOW_TO_DECIDE}`
    : `${numbers} Só fale delas se ele falar.`;
}
