/** O que se faz com as palavras ouvidas e com as que se vão dizer. */

const flat = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const tokens = (text: string) => flat(text).match(/[\p{L}\p{N}]+/gu) ?? [];

/** Como o reconhecimento escreve "ASTRO". Em gravações saiu também "lastro", "mastro", "pastro", "astor", "aston" e "astu". */
const NAME = /^\p{L}?ast(?:r[oua]s?|or|on|u)$/u;
/** A palavra pode vir depois de um "ó" ou de um "ei", mas não a meio de uma frase. */
const LEAD = 3;

/** Tira o nome do princípio do pedido. Sem o nome, o pedido não era para o ASTRO. */
export function afterName(heard: string): string | undefined {
  const words = [...heard.matchAll(/[\p{L}\p{N}]+/gu)];
  const at = words.slice(0, LEAD).findIndex(([word]) => NAME.test(flat(word)));
  const name = words[at];
  if (!name) return undefined;
  const rest = heard.slice(name.index + name[0].length).replace(/^[\s\p{P}]+/u, "");
  return rest && rest[0]!.toUpperCase() + rest.slice(1);
}

const HUSH = new Set([
  "para", "pare", "parar", "para ai", "pode parar", "chega", "silencio", "quieto", "cala", "cala a boca", "cancela", "cancelar", "deixa", "deixa pra la",
]);
/** Pedidos para se calar, que não precisam do modelo. */
export const isHush = (request: string): boolean => HUSH.has(tokens(request).join(" "));

/** O microfone apanhou o próprio ASTRO: quase tudo o que se ouviu é o que ele estava a dizer. */
export function isEcho(heard: string, saying: string): boolean {
  const said = new Set(tokens(saying));
  const words = tokens(heard);
  return words.length > 0 && words.filter((word) => said.has(word)).length >= words.length * 0.8;
}

/** Abaixo disto, junta-se à frase seguinte: frases muito curtas soam cortadas. */
const SHORT = 25;

/** Parte uma resposta que ainda está a chegar em frases inteiras, para a voz começar cedo. */
export class Sentences {
  #at = 0;
  #seen = "";

  /** O texto todo até agora. Devolve só as frases novas que já acabaram. */
  push(text: string): string[] {
    // Um passo novo da resposta recomeça o texto.
    const before = text.startsWith(this.#seen.slice(0, this.#at)) ? [] : this.end();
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
