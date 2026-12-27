const UNITS = ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
const TENS = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const HUNDREDS = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];
const SCALES = [["", ""], ["mil", "mil"], ["milhão", "milhões"], ["bilhão", "bilhões"], ["trilhão", "trilhões"]] as const;
const ORDINALS = ["", "primeiro", "segundo", "terceiro", "quarto", "quinto", "sexto", "sétimo", "oitavo", "nono", "décimo"];

function group(n: number, feminine: boolean): string {
  if (n === 100) return "cem";
  const parts: string[] = [];
  const hundreds = HUNDREDS[Math.floor(n / 100)]!;
  if (hundreds) parts.push(feminine ? hundreds.replace(/os$/, "as") : hundreds);
  const rest = n % 100;
  const unit = (u: number) => (feminine && u === 1 ? "uma" : feminine && u === 2 ? "duas" : UNITS[u]!);
  if (rest >= 20) {
    parts.push(TENS[Math.floor(rest / 10)]!);
    if (rest % 10) parts.push(unit(rest % 10));
  } else if (rest) parts.push(unit(rest));
  return parts.join(" e ");
}

export const digits = (text: string): string => [...text].filter((c) => /\d/.test(c)).map((c) => UNITS[Number(c)]).join(" ");

/** Um número inteiro por extenso, em português do Brasil. */
export function words(text: string, feminine = false): string {
  // Códigos e telefones dizem-se algarismo a algarismo.
  if (text.length > 15 || /^0\d/.test(text)) return digits(text);
  let n = Number(text);
  if (n === 0) return UNITS[0]!;
  const groups: string[] = [];
  let last = 0;
  for (let scale = 0; n > 0; scale++, n = Math.floor(n / 1000)) {
    const value = n % 1000;
    if (!value) continue;
    if (!groups.length) last = value;
    const name = SCALES[scale]![value === 1 ? 0 : 1];
    // "mil", e não "um mil". De milhão para cima, o número é sempre masculino.
    groups.unshift(scale === 1 && value === 1 ? name : `${group(value, feminine && scale < 2)}${name && ` ${name}`}`);
  }
  if (groups.length === 1) return groups[0]!;
  // "mil duzentos e cinquenta", mas "dois mil e vinte" e "mil e cem".
  return `${groups.slice(0, -1).join(" ")}${last < 100 || last % 100 === 0 ? " e " : " "}${groups.at(-1)}`;
}

export function ordinal(text: string, feminine: boolean): string {
  const name = ORDINALS[Number(text)];
  if (!name) return words(text, feminine);
  return feminine ? name.replace(/o$/, "a") : name;
}

const NOT_NOUNS = /^(?:a|as|à|às|da|das|na|nas|para|mas|cada|já|ela|elas|era|outra|numa|pela|pelas|toda|todas)$/;
const MASCULINE = /^(?:dia|problema|programa|sistema|tema|mapa|planeta|idioma|cinema|poema|esquema|diploma|telegrama|diagrama|quilograma|grama|atleta|colega|artista|motorista)s?$/;
const FEMININE = /(?:as?|ã|ãs|ção|ções|são|sões|dades?|gem|gens|vez|vezes|noites?|tardes?|partes?|chaves?|luz|luzes|redes?|frases?|fontes?|voz|vozes|cor|cores|flor|flores|séries?|mãe|mães|mulher|mulheres)$/;

/** Diz se o nome que vem a seguir ao número é feminino: "duas reuniões", mas "dois dias". */
export function isFeminine(next: string | undefined): boolean {
  const noun = next?.toLowerCase() ?? "";
  return !NOT_NOUNS.test(noun) && !MASCULINE.test(noun) && (FEMININE.test(noun) || noun === "reuniões" || noun === "reunião" || noun === "opiniões" || noun === "opinião");
}
