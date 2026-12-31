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

/** Este texto fala do ASTRO, ou de alguma coisa que soa a ele. */
export const names = (text: string): boolean => flat(text).includes("astr");

/** O que se ouviu é o ASTRO a dizer `said`, onde vem o nome dele. A transcrição do eco troca algumas palavras. */
export function isEcho(heard: string, said: string): boolean {
  if (!names(said)) return false;
  const own = new Set(tokens(said));
  const words = tokens(heard);
  return words.filter((word) => own.has(word) || NAME.test(word)).length > words.length * 0.6;
}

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
  "para de falar", "para por favor", "chega por favor", "ja chega", "espera", "espere", "espera ai", "espera um pouco", "um momento", "calma", "esquece", "esquece isso", "deixa isso",
]);
/** Pedidos para se calar, que não precisam do modelo. */
export const isHush = (request: string): boolean => HUSH.has(tokens(request).join(" "));

const ENOUGH = new Set(["para", "pare", "parar", "para ai", "pode parar", "chega", "ja chega", "chega por favor", "para por favor", "silencio", "quieto"]);
/** Com o ASTRO já calado e sem nada a fazer, "para" só pode ser a conversa. "Espera" não é. */
export const isEnough = (request: string): boolean => ENOUGH.has(tokens(request).join(" "));

const FIXES = /^(?:nao(?! (?:esque|deix|se esque))|alias|quer dizer|quero dizer|digo|na verdade|ou melhor|corrigindo|desculpa|so(?! (?:mais )?uma)|tambem|mas|ou|em vez|(?:com|sem)(?! (?:que|quem|qual|quant|licenca)))\b/u;
/** Corrige ou acrescenta o que se acabou de pedir, em vez de pedir outra coisa: "só até 200 euros", "não, em libras". */
export const fixes = (request: string): boolean => FIXES.test(flatten(request));

const STOP_ALL = /^(?:astro )?(?:(?:para|pare|parar|pode parar|interrompe|interrompa) (?:com )?tudo|paratudo|(?:(?:faz|faca|aciona|acione|ativa|ative|puxa|puxe) )?(?:a |o )?(?:parada|freio|travao) de emergencia)(?: (?:agora|ja|agora mesmo|imediatamente|por favor|astro))*$/u;
/** A paragem de emergência. "Desliga tudo" fica de fora: é das luzes. */
export const isStopAll = (request: string): boolean => STOP_ALL.test(flatten(request));

const BYE = /\b(?:tchau(?: tchau)?|adeus|ate (?:logo|mais|ja|amanha|depois)|(?:muito )?obrigad[oa]|valeu|(?:por (?:hoje|agora|enquanto) )?(?:e|era) (?:so|tudo)(?: isso)?(?: (?:por (?:hoje|agora|enquanto)|mesmo))?|(?:pode )?(?:descansar|parar de ouvir|para de ouvir)|(?:encerra|encerrar|termina|terminar|acaba|acabar|acabou|fim)(?: (?:a|da|de))? conversa)\b/gu;
/** Palavras que acompanham uma despedida sem pedirem nada. */
const WITH_BYE = /\b(?:astro|ok|entao|pronto|ja|esta|bom|bem|certo|beleza|por|hoje|agora|enquanto|e|ate|a|o|voce|pode|boa|noite|por tudo|mais nada)\b/gu;
/** Despediu-se, e não pediu mais nada. */
export function isBye(request: string): boolean {
  const said = tokens(request).join(" ");
  const rest = said.replace(BYE, " ");
  return rest !== said && !rest.replace(WITH_BYE, " ").trim();
}

/** Sons que se fazem a pensar, e que a transcrição escreve como palavras. */
const FILLER = /^(?:h?[aeou]+h*n?|h?u?m+)$/u;
/** Numa conversa sem o nome, isto não é um pedido. */
export const isNoise = (heard: string): boolean => tokens(heard).every((word) => FILLER.test(word));

/** Abaixo disto, junta-se à frase seguinte: frases muito curtas soam cortadas. */
const SHORT = 25;
/** Letras do princípio que chegam para ver se é ainda o mesmo passo da resposta. */
const SAME = 8;

/** O que vem em `text` depois de `said`, sem olhar aos espaços, que mudam ao juntar passos. */
function after(text: string, said: string): string | undefined {
  let at = 0;
  for (const letter of said.replace(/\s+/g, "")) {
    while (/\s/.test(text[at] ?? "")) at++;
    if (!text.startsWith(letter, at)) return undefined;
    at += letter.length;
  }
  return text.slice(at);
}

/** Parte uma resposta que ainda está a chegar em frases inteiras, para a voz começar cedo. */
export class Sentences {
  #at = 0;
  #seen = "";
  /** O que já se disse em cada passo da resposta que acabou. */
  readonly #steps: string[] = [];

  /** O texto todo até agora. Devolve só as frases novas que já acabaram. */
  push(text: string): string[] {
    // O Gateway limpa o texto entre passos, e às vezes também no fim: numa resposta curta, dizia-se "Fica" e depois "o lembrete".
    if (!text.trim()) return this.pause();
    // Um passo novo da resposta recomeça o texto.
    // Do que ainda não se disse basta o princípio: o fim pode mudar enquanto chega.
    const known = this.#seen.slice(0, Math.max(this.#at, SAME)).trim();
    const before = text.trimStart().startsWith(known) ? [] : this.end();
    this.#seen = text;
    return [...before, ...this.#take(false)];
  }

  /** A resposta parou de chegar, por exemplo para pesquisar: se o que falta dizer é uma frase inteira, é para dizer já. */
  pause(): string[] {
    return /\p{L}{2}[.!?…]["”»)*_]*\s*$/u.test(this.#seen.slice(this.#at)) ? this.#take(true) : [];
  }

  /** O resto, quando a resposta acaba. */
  end(): string[] {
    const rest = this.#take(true);
    if (this.#at) this.#steps.push(this.#seen);
    this.#at = 0;
    this.#seen = "";
    return rest;
  }

  /** A resposta acabou, com este texto. Pode trazer só o último passo ou todos juntos: diz-se o que ainda não se disse. */
  finish(text: string): string[] {
    const steps = [...this.#steps, this.#seen.slice(0, this.#at)];
    for (let first = 0; first < steps.length; first++) {
      const rest = after(text, steps.slice(first).join(""));
      if (rest === undefined) continue;
      this.#seen = rest;
      this.#at = 0;
      return [...this.push(rest), ...this.end()];
    }
    return [...this.push(text), ...this.end()];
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
