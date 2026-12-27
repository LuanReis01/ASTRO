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
/** "Hora" é feminino, e os sintetizadores leem "1" e "2" no masculino. */
const HOURS: Readonly<Record<number, string>> = { 1: "uma", 2: "duas", 21: "vinte e uma", 22: "vinte e duas" };

function money(symbol: string, amount: string): string {
  const [one, many, cents] = CURRENCIES[symbol]!;
  const [whole = "", fraction = ""] = amount.replaceAll(".", "").split(",");
  const main = `${whole} ${Number(whole) === 1 ? one : many}`;
  const rest = Number(fraction.padEnd(2, "0"));
  return rest ? `${main} e ${rest} ${rest === 1 ? cents.slice(0, -1) : cents}` : main;
}

function time(hour: string, minute: string | undefined): string {
  const h = Number(hour);
  const m = Number(minute ?? 0);
  if (m >= 10) return `${HOURS[h] ?? h} e ${m}`;
  return `${HOURS[h] ?? h} ${h === 1 ? "hora" : "horas"}${m ? ` e ${m}` : ""}`;
}

/** Transforma o texto escrito no que deve ser dito em voz alta, em português do Brasil. */
export function speakable(text: string): string {
  return text
    .replace(/```[\s\S]*?(```|$)/g, " O código está na tela. ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S*[^\s.,;:!?)]/g, "link")
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u200D\uFE0F]/gu, " ")
    // Títulos e listas passam a frases, para a voz fazer uma pausa.
    .replace(/^[ \t]*(?:#{1,6}|[-*•]|>)[ \t]+/gm, "")
    .replace(/([^\s.,;:!?])[ \t]*\n+/g, "$1.\n")
    .replace(/[*`~]{1,3}(?=\S)|(?<=\S)[*`~]{1,3}|(?<![\p{L}\p{N}_])_{1,3}(?=\S)|(?<=\S)_{1,3}(?![\p{L}\p{N}_])/gu, "")
    .replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, (all, day, month, year) =>
      MONTHS[month - 1] ? `${Number(day) === 1 ? "primeiro" : Number(day)} de ${MONTHS[month - 1]} de ${year}` : all)
    .replace(/(US\$|R\$|\$|€)\s?(\d[\d.]*(?:,\d{1,2})?)(?!\d)/g, (_, symbol, amount) => money(symbol, amount.replace(/\.$/, "")) + (amount.endsWith(".") ? "." : ""))
    .replace(/(\d[\d.]*(?:,\d{1,2})?)\s?€/g, (_, amount) => money("€", amount))
    .replace(/\b([01]?\d|2[0-3])(?:h([0-5]\d)?|:([0-5]\d))(?:min)?(?![\p{L}\d:])/gu, (_, hour, a, b) => time(hour, a ?? b))
    .replace(/(\d)\s?(km\/h|km|kg|cm|mm|GB|MB|%|[°º]C|°)(?![\p{L}\d])/gu, (_, digit, unit, offset: number, all: string) => {
      const single = digit === "1" && !/[\d.,]/.test(all[offset - 1] ?? "");
      return `${digit} ${UNITS[unit]![single ? 0 : 1]}`;
    })
    .replace(/(?<=\d)\.(?=\d{3}(?!\d))/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
