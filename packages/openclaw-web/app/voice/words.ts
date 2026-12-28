/** O que se faz com as palavras ouvidas e com as que se vão dizer. */

const flat = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Só as palavras, sem acentos nem pontuação. */
export const flatten = (text: string): string => tokens(text).join(" ");
const tokens = (text: string) => flat(text).match(/[\p{L}\p{N}]+/gu) ?? [];

/** Como o reconhecimento escreve "ASTRO". Em gravações saiu também "lastro", "mastro", "pastro", "astor", "astur", "astre", "aston" e "astu". Às vezes muda de língua e usa o alfabeto russo. */
const NAME = /^(?:\p{L}?ast(?:r[oua]s?|re|[ou]r|on|u)|астр[оуа])$/u;
/**
 * O detetor já ouviu a palavra, por isso a transcrição pode só começar por algo parecido. Em testes, "ASTRO" saiu
 * escrito como "aço", "acho", "asto", "hasta", "basta", "a sua" e "as tu".
 */
const ALIKE = /^\p{L}?a(?:ss?[aou]|s?ch?[aou]?|st[aou]?)$/u;
/** As mesmas trocas, partidas em duas palavras. */
const SPLIT = /^(?:h?as? (?:s?tu?|sua?|to)|h?ast (?:tu|du))$/u;
/** O nome colado à palavra seguinte: "Astroabre o calendário". */
const GLUED = /^astr[ou](?!n|log)(?=\p{L}{2})/u;
const CALL = /^(?:o|oi|ei|e|ey|ola)$/u;
/** A palavra pode vir depois de um "ó" ou de um "ei", mas não a meio de uma frase. */
const LEAD = 3;

/** Como se escreveu uma gravação que só tinha o nome, se não for das formas que já se conhecem. */
export function spelling(heard: string): string | undefined {
  const name = tokens(heard).join(" ");
  // Uma forma mais curta ou mais comprida apanhava o princípio de outras frases.
  return name.length >= 3 && name.split(" ").length <= 2 && afterName(heard) === undefined ? name : undefined;
}

/**
 * Tira o nome do princípio do pedido. Sem o nome, o pedido não era para o ASTRO. `own` são as formas em que a
 * transcrição escreve o nome quando é o dono a dizê-lo.
 */
export function afterName(heard: string, own: readonly string[] = []): string | undefined {
  const words = [...heard.matchAll(/[\p{L}\p{N}]+/gu)];
  const after = (index: number) => {
    const rest = heard.slice(index).replace(/^[\s\p{P}]+/u, "");
    return rest && rest[0]!.toUpperCase() + rest.slice(1);
  };
  const end = (at: number) => words[at]!.index + words[at]![0].length;
  const at = words.slice(0, LEAD).findIndex(([word]) => NAME.test(flat(word)));
  if (at >= 0) return after(end(at));
  if (!words[0]) return undefined;

  const first = words.length > 1 && CALL.test(flat(words[0][0])) ? 1 : 0;
  const word = words[first]!;
  const next = words[first + 1];
  if (next && SPLIT.test(`${flat(word[0])} ${flat(next[0])}`)) return after(end(first + 1));
  if (ALIKE.test(flat(word[0])) || own.includes(flat(word[0]))) return after(end(first));
  if (next && own.includes(`${flat(word[0])} ${flat(next[0])}`)) return after(end(first + 1));
  const glued = GLUED.exec(flat(word[0]));
  return glued ? after(word.index + glued[0].length) : undefined;
}

/** O nome foi mesmo escrito, e não só algo parecido. */
export const isCertain = (heard: string, own: readonly string[] = []): boolean => {
  const words = tokens(heard).slice(0, LEAD);
  return words.some((word) => NAME.test(word)) || words.some((word, i) => own.includes(word) || own.includes(`${word} ${words[i + 1]}`));
};

const HUSH = new Set([
  "para", "pare", "parar", "para ai", "pode parar", "chega", "silencio", "quieto", "cala", "cala a boca", "cancela", "cancelar", "deixa", "deixa pra la",
]);
/** Pedidos para se calar, que não precisam do modelo. */
export const isHush = (request: string): boolean => HUSH.has(tokens(request).join(" "));

/** O microfone apanhou o próprio ASTRO: quase tudo o que se ouviu é o que ele estava a dizer. */
export function isEcho(heard: string, saying: string): boolean {
  const said = tokens(saying);
  const words = tokens(heard);
  // A gravação pode começar ou acabar a meio de uma palavra.
  const known = (word: string, at: number) => said.some((whole) => whole === word
    || word.length > 1 && (at === 0 && whole.endsWith(word) || at === words.length - 1 && whole.startsWith(word)));
  return words.length > 0 && words.filter(known).length >= words.length * 0.8;
}

/** O que se ouviu por cima do ASTRO não era um pedido: era o eco dele, um barulho ou uma palavra solta. */
export const isMistaken = (heard: string, saying: string): boolean =>
  !isHush(heard) && (tokens(heard).length < 2 || isEcho(heard, saying));

/** Abaixo disto, junta-se à frase seguinte: frases muito curtas soam cortadas. */
const SHORT = 25;
/** Letras do princípio que chegam para ver se é ainda o mesmo passo da resposta. */
const SAME = 8;

/** Parte uma resposta que ainda está a chegar em frases inteiras, para a voz começar cedo. */
export class Sentences {
  #at = 0;
  #seen = "";

  /** O texto todo até agora. Devolve só as frases novas que já acabaram. */
  push(text: string): string[] {
    // Um passo novo da resposta recomeça o texto.
    // Do que ainda não se disse basta o princípio: o fim pode mudar enquanto chega.
    const known = this.#seen.slice(0, Math.max(this.#at, SAME)).trim();
    const before = text.trimStart().startsWith(known) ? [] : this.end();
    this.#seen = text;
    return [...before, ...this.#take(false)];
  }

  /** O resto, quando a resposta acaba. */
  end(): string[] {
    const rest = this.#take(true);
    this.#at = 0;
    this.#seen = "";
    return rest;
  }

  #take(all: boolean): string[] {
    const found: string[] = [];
    const add = (end: number) => {
      const sentence = this.#seen.slice(this.#at, end).replace(/^\s*\|.*$/gm, "").trim();
      if (/[\p{L}\p{N}]/u.test(sentence)) found.push(sentence);
      this.#at = end;
    };
    for (const { index, 0: mark } of this.#seen.matchAll(/[.!?…]+["”»)*_]*(?=\s)|\n+/g)) {
      const end = index + mark.length;
      if (end <= this.#at) continue;
      const part = this.#seen.slice(this.#at, end);
      // Dentro de um bloco de código, depois do número de uma lista ou de uma abreviatura, a frase não acabou.
      if ((part.match(/```/g)?.length ?? 0) % 2 || /(?:^|\s)(?:\d+|\p{Lu}|[SD]ra?|Profa?|Av|etc|ex)\.$/u.test(part)) continue;
      if (part.trim().length < SHORT) continue;
      add(end);
    }
    if (all) add(this.#seen.length);
    return found;
  }
}
