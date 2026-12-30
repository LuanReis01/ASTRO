/** Durante este tempo, "todas" ou "a segunda" ainda é sobre as propostas. */
const STILL_MS = 10 * 60_000;
const ABOUT = /novidade|melhoria|melhor(?:ar|e)(?![a-z])|propost|aprov|recus|rejeit|implement|atualizac|funcionalidade/;

export const HOW_TO_DECIDE = "Se o usuário quiser uma, várias ou todas, chame approve já, uma vez para cada uma, com o número e o título. "
  + "A autorização aparece na tela dele. Sem essa chamada nada fica registrado: nunca diga que registrou.";

const HOW_TO_SUGGEST = "Se ele pedir que você passe a fazer algo que ainda não faz, chame suggest com um título curto, em vez de só dizer que não consegue: fica registrado como pedido dele.";

const normal = (message: string) => message.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Só estas palavras: "aprova as melhorias" ou "melhorias para a cozinha" já são outra coisa. */
const LIST_WORDS = new Set(("astro ei ok entao agora ainda diz diga dizer me lista liste listar mostra mostre mostrar ver le leia ler conta conte relembra lembra quero pode podes "
  + "qual quais que o a as os e uma duas tres quatro cinco todas sao estao esta esteja estejam ha tem tens temos existe existem tenho falta faltam sua suas tua tuas seu do da de no na "
  + "melhoria melhorias proposta propostas atualizacao atualizacoes sistema espera pendente pendentes aguardando nova novas para pra por mim voce tu minha decisao aprovacao resposta favor").split(" "));
const ASKS = /\b(?:qua(?:l|is)|que|diz|diga|list(?:a|e|ar)|mostr\w+|ver|le|leia|ler|cont[ae]|relembra|lembra|ha|tem|tens|existem?|falta[m]?|pendentes?|espera)\b/;

/** A pessoa só quer saber que melhorias há. */
export function asksList(message: string): boolean {
  const text = normal(message).replace(/\b(?:para|pra|por) (?:eu )?(?:aprovar|decidir|autorizar)\b/g, "por decisao");
  const words = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.length <= 16 && /\bmelhorias?\b/.test(text) && ASKS.test(text) && words.every((word) => LIST_WORDS.has(word) || /^\d$/.test(word));
}

/** Sabe se a pessoa está a falar das melhorias, para só gastar o pedido com instruções quando servem. */
export class Talk {
  readonly #last = new Map<string, number>();

  about(sessionKey: string, message: string, now = Date.now()): boolean {
    if (ABOUT.test(normal(message))) this.#last.set(sessionKey, now);
    for (const [key, at] of this.#last) if (now - at > STILL_MS) this.#last.delete(key);
    return this.#last.has(sessionKey);
  }
}

/** Só os números: o texto das propostas vem de fora e só entra quando o modelo as lê. */
export function hintFor(waiting: readonly number[], about: boolean): string | undefined {
  if (waiting.length === 0) {
    return about ? `Não há melhorias do ASTRO à espera de decisão. Se o usuário quiser novidades do ASTRO, procure com astro_improvements e action search. ${HOW_TO_SUGGEST}` : undefined;
  }
  const numbers = `Melhorias do ASTRO à espera da decisão do usuário: ${waiting.join(", ")}.`;
  return about
    ? `${numbers} Se ele perguntar por novidades ou por elas, chame astro_improvements com action list antes de responder, mesmo que não siga notícias: aqui só tem os números, e inventar do que tratam engana-o. ${HOW_TO_DECIDE} ${HOW_TO_SUGGEST}`
    : `${numbers} Só fale delas se ele falar.`;
}
