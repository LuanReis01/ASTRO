import { digits, isFeminine, ordinal, words } from "./numbers.ts";

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const CURRENCIES: Readonly<Record<string, readonly [one: string, many: string, cents: string]>> = {
  "R$": ["real", "reais", "centavos"],
  "US$": ["dólar", "dólares", "centavos"],
  $: ["dólar", "dólares", "centavos"],
  "€": ["euro", "euros", "centavos"],
};
const UNITS: Readonly<Record<string, readonly [one: string, many: string]>> = {
  "km/h": ["quilômetro por hora", "quilômetros por hora"],
  km: ["quilômetro", "quilômetros"],
  kg: ["quilo", "quilos"],
  cm: ["centímetro", "centímetros"],
  mm: ["milímetro", "milímetros"],
  GB: ["gigabyte", "gigabytes"],
  MB: ["megabyte", "megabytes"],
  "%": ["por cento", "por cento"],
  "°C": ["grau", "graus"],
  "ºC": ["grau", "graus"],
  "°": ["grau", "graus"],
};
const LETTERS: Readonly<Record<string, string>> = {
  A: "á", B: "bê", C: "cê", D: "dê", E: "é", F: "éfe", G: "gê", H: "agá", I: "i", J: "jota", K: "cá", L: "éle", M: "eme",
  N: "ene", O: "ó", P: "pê", Q: "quê", R: "érre", S: "ésse", T: "tê", U: "u", V: "vê", W: "dáblio", X: "xis", Y: "ípsilon", Z: "zê",
};
const ACRONYMS: Readonly<Record<string, string>> = { OK: "oquei", EUA: "Estados Unidos", API: "á pê i", UTI: "u tê i", UOL: "uól" };
const ROMAN: Readonly<Record<string, number>> = { I: 1, V: 5, X: 10 };
const ABBREVIATIONS: Readonly<Record<string, string>> = {
  "Sr.": "senhor", "Sra.": "senhora", "Dr.": "doutor", "Dra.": "doutora", "Prof.": "professor", "Profa.": "professora",
  "Av.": "avenida", "etc.": "etcétera", "p. ex.": "por exemplo", "nº": "número", "min.": "minutos",
};

function money(symbol: string, amount: string): string {
  const [one, many, cents] = CURRENCIES[symbol]!;
  const [whole = "", fraction = ""] = amount.replaceAll(".", "").split(",");
  const main = `${words(whole)}${/^[1-9]\d*0{6}$/.test(whole) ? " de" : ""} ${Number(whole) === 1 ? one : many}`;
  const rest = Number(fraction.padEnd(2, "0"));
  const small = `${words(String(rest))} ${rest === 1 ? cents.slice(0, -1) : cents}`;
  if (!rest) return main;
  return Number(whole) ? `${main} e ${small}` : small;
}

function time(hour: string, minute: string | undefined): string {
  const h = Number(hour);
  const m = Number(minute ?? 0);
  const spoken = words(String(h), true);
  if (m === 30) return `${spoken} e meia`;
  if (m >= 10) return `${spoken} e ${words(String(m))}`;
  return `${spoken} ${h === 1 ? "hora" : "horas"}${m ? ` e ${words(String(m))}` : ""}`;
}

/** Soletra as siglas que não se leem como uma palavra: "PDF" passa a "pê dê éfe", e "NASA" fica "Nasa". */
function acronym(letters: string): string {
  if (ACRONYMS[letters]) return ACRONYMS[letters];
  if (/^X{0,3}(?:IX|IV|V?I{0,3})$/.test(letters)) {
    const values = [...letters].map((c) => ROMAN[c]!);
    return words(String(values.reduce((total, v, i) => total + (v < (values[i + 1] ?? 0) ? -v : v), 0)));
  }
  const word = letters.length > 4 ? /[AEIOU]/.test(letters) : letters.length > 2 && /^[^AEIOU]?(?:[AEIOU][^AEIOU])+[AEIOU]?$/.test(letters);
  return word ? letters[0] + letters.slice(1).toLowerCase() : [...letters].map((c) => LETTERS[c]).join(" ");
}

/** Escreve por extenso os números que sobraram. A voz do ASTRO não sabe ler algarismos. */
function numbers(text: string): string {
  return text
    .replace(/(?<![\d-])(\d{4,5})-(\d{4})(?![\d-])/g, (_, a, b) => `${digits(a)}, ${digits(b)}`)
    .replace(/(?<![\d.,-])(\d{1,4})\s?[-–]\s?(\d{1,4})(?![\d.,]*\d|-)/g, (all, a, b) => (Number(a) < Number(b) ? `${a} a ${b}` : all))
    .replace(/(?<![\p{L}\d.,])[-−](?=\d)/gu, "menos ")
    .replace(/(\d+)([ºª])/g, (_, n, mark) => ordinal(n, mark === "ª"))
    .replace(/\d+(?:\.\d+)+/g, (all) => ` ${all.split(".").map((n) => words(n)).join(" ponto ")} `)
    .replace(/(\d+),(\d+)/g, (_, a, b) => `${words(a)} vírgula ${words(b)}`)
    .replace(/(\d+)(?:(\s+)(?=([\p{L}]+)))?/gu, (_, n, space = "", next, offset: number, all: string) => {
      const before = /[\p{L}]/u.test(all[offset - 1] ?? "") ? " " : "";
      const after = !space && /[\p{L}]/u.test(all[offset + n.length] ?? "") ? " " : space;
      return `${before}${words(n, isFeminine(next))}${after}`;
    });
}

/** Transforma o texto escrito no que deve ser dito em voz alta, em português do Brasil. */
export function speakable(text: string): string {
  const plain = text
    .replace(/```[\s\S]*?(```|$)/g, " O código está na tela. ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S*[^\s.,;:!?)]/g, "link")
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u200D\uFE0F]/gu, " ")
    // Títulos e listas passam a frases, para a voz fazer uma pausa.
    .replace(/^[ \t]*(?:#{1,6}|[-*•]|>)[ \t]+/gm, "")
    .replace(/([^\s.,;:!?])[ \t]*\n+/g, "$1.\n")
    .replace(/[*`~]{1,3}(?=\S)|(?<=\S)[*`~]{1,3}|(?<![\p{L}\p{N}_])_{1,3}(?=\S)|(?<=\S)_{1,3}(?![\p{L}\p{N}_])/gu, "")
    .replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, (all, day, month, year) =>
      MONTHS[month - 1] ? `${Number(day) === 1 ? "primeiro" : words(String(Number(day)))} de ${MONTHS[month - 1]} de ${words(year)}` : all)
    .replace(/(US\$|R\$|\$|€)\s?(\d[\d.]*(?:,\d{1,2})?)(?!\d)/g, (_, symbol, amount) => money(symbol, amount.replace(/\.$/, "")) + (amount.endsWith(".") ? "." : ""))
    .replace(/(\d[\d.]*(?:,\d{1,2})?)\s?€/g, (_, amount) => money("€", amount))
    .replace(/\b([01]?\d|2[0-3])(?:h([0-5]\d)?|:([0-5]\d))(?:min)?(?![\p{L}\d:])/gu, (_, hour, a, b) => time(hour, a ?? b))
    .replace(/(\d)\s?(km\/h|km|kg|cm|mm|GB|MB|%|[°º]C|°)(?![\p{L}\d])/gu, (_, digit, unit, offset: number, all: string) => {
      const single = digit === "1" && !/[\d.,]/.test(all[offset - 1] ?? "");
      return `${digit} ${UNITS[unit]![single ? 0 : 1]}`;
    })
    .replace(/(?<![\d.])\d{1,3}(?:\.\d{3})+(?![\d.]*\d)/g, (all) => all.replaceAll(".", ""))
    .replace(/(?<![\p{L}\d])(?:Sra?|Dra?|Profa?|Av|min|etc)\.|p\. ex\.|nº/gu, (all, offset: number, whole: string) =>
      // O ponto de "etc." também pode acabar a frase.
      (ABBREVIATIONS[all] ?? all) + (all === "etc." && /^\s*(?:$|\p{Lu})/u.test(whole.slice(offset + all.length)) ? "." : ""))
    // Pausas curtas, como quem fala: os parênteses, os travessões e as reticências viram vírgulas.
    .replace(/\s*\(([^()]*)\)(?=([.,;:!?])?)/g, (_, inside, mark) => `, ${inside}${mark ? "" : ","}`)
    .replace(/\s+[–—]\s+|\s*(?:…|\.{3})(?=\s+\p{Ll})|;/gu, ", ")
    .replace(/…|\.{3}/g, ".");
  return numbers(plain)
    .replace(/(?<![\p{L}_])([A-Z]{2,})(s?)(?![\p{L}_])/gu, (_, letters, plural) => acronym(letters) + plural)
    .replace(/\s+/g, " ")
    .replace(/\s+(?=[.,;:!?])/g, "")
    .trim();
}
