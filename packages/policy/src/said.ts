export const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** Palavras com que o modelo põe na terceira pessoa o que ela disse, e as que não dizem nada sozinhas. */
const FRAME = new Set(("usuario pessoa ele ela dele dela seu sua seus suas chama gosta prefere quer deseja tem mora trabalha usa esta como "
  + "o a os as e um uma de do da dos das em no na nos nas por pelo pela para pra com que se ao sobre").split(" "));
export const DENIES = new Set(["nao", "nunca", "sem", "nenhum", "nenhuma", "jamais"]);
/** Só o fim pode mudar, como em "acompanho" e "acompanhar". "Comprar" e "compare" são palavras diferentes. */
function same(one: string, other: string): boolean {
  if (one === other) return true;
  const longest = Math.max(one.length, other.length);
  if (longest < 5 || /\d/.test(one)) return false;
  return one.slice(0, Math.max(4, longest - 2)) === other.slice(0, Math.max(4, longest - 2));
}

/** As palavras que dizem alguma coisa. */
export const ownWords = (text: string): string[] => plain(text).filter((word) => !FRAME.has(word) && !DENIES.has(word));
export const hasWord = (message: readonly string[], word: string): boolean => message.some((one) => same(one, word));

/** "Não gosto de café" não pode passar a "gosta de café", nem o contrário. */
export function sameDenial(text: string, heard: ReadonlyArray<readonly string[]>): boolean {
  const own = ownWords(text);
  const denied = heard.filter((message) => own.some((word) => hasWord(message, word))).flat().some((word) => DENIES.has(word));
  return plain(text).some((word) => DENIES.has(word)) === denied;
}

/** O facto só tem palavras que ela disse há pouco: já o disse uma vez, não é preciso confirmar outra. */
export function saidAlready(content: unknown, messages: readonly string[]): boolean {
  const text = String(content);
  const heard = messages.map(plain);
  const own = ownWords(text);
  return own.length > 0 && own.every((word) => heard.some((message) => hasWord(message, word))) && sameDenial(text, heard);
}
