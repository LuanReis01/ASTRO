/** Câmbio da Frankfurter: gratuita, sem conta nem chave. São as taxas de referência dos bancos centrais, uma vez por dia. */
import type { Get } from "./weather.ts";

export interface Rate { readonly from: string; readonly to: string; readonly rate: number; /** AAAA-MM-DD. */ readonly date: string }

export const rateUrl = (from: string, to: string) => `https://api.frankfurter.dev/v2/rate/${from.toLowerCase()}/${to.toLowerCase()}`;

const DAY = 86_400_000;
/** Nos feriados não há taxas novas. Mais velha do que isto, já não é uma cotação. */
const OLDEST_MS = 10 * DAY;
const KEEP_MS = 60 * 60_000;

/** Lê uma taxa. O que vier trocado, velho ou sem sentido é um erro, e nunca um número inventado. */
export async function readRate(get: Get, from: string, to: string, now = Date.now(), signal?: AbortSignal): Promise<Rate> {
  const found = JSON.parse(await get(rateUrl(from, to), signal)) as Record<string, unknown>;
  const { rate, date } = found;
  if (found["base"] !== from || found["quote"] !== to) throw new Error("o câmbio veio de outras moedas");
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) throw new Error("o câmbio veio sem valor");
  const day = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date) : NaN;
  if (Number.isNaN(day) || day > now + DAY) throw new Error("o câmbio veio sem data");
  if (now - day > OLDEST_MS) throw new Error(`o último câmbio é de ${String(date)}`);
  return { from, to, rate, date: date as string };
}

/** Não muda durante o dia: a mesma pergunta não volta a sair. */
export function createRates(get: Get) {
  const kept = new Map<string, { readonly at: number; readonly rate: Rate }>();
  return async (from: string, to: string, signal?: AbortSignal, now = Date.now()): Promise<Rate> => {
    if (from === to) throw new Error("As duas moedas são a mesma.");
    const known = kept.get(from + to);
    if (known && now - known.at < KEEP_MS) return known.rate;
    const rate = await readRate(get, from, to, now, signal);
    if (kept.size > 50) kept.clear();
    kept.set(from + to, { at: now, rate });
    return rate;
  };
}
export type Rates = ReturnType<typeof createRates>;

const COINS: ReadonlyArray<{ readonly code: string; readonly said: string; readonly one: string; readonly many: string; readonly the: string }> = [
  { code: "USD", said: "dolar(?:es)?(?: americanos?)?", one: "dólar", many: "dólares", the: "O" },
  { code: "EUR", said: "euros?", one: "euro", many: "euros", the: "O" },
  { code: "BRL", said: "rea(?:l|is)(?: brasileiros?)?", one: "real", many: "reais", the: "O" },
  { code: "GBP", said: "libras?(?: esterlinas?)?", one: "libra", many: "libras", the: "A" },
  { code: "CHF", said: "francos? suicos?", one: "franco suíço", many: "francos suíços", the: "O" },
  { code: "JPY", said: "ienes?", one: "iene", many: "ienes", the: "O" },
];
const coin = (code: string) => COINS.find((one) => one.code === code)!;
const COIN = `(${COINS.map(({ said }) => said).join("|")})`;
const codeOf = (said: string | undefined) => said === undefined ? undefined : COINS.find((one) => new RegExp(`^(?:${one.said})$`).test(said))?.code;

const START = "^(?:astro[, ]+)?(?:e )?";
const END = "(?: (?:hoje|agora|neste momento|por favor))*[ .?!]*$";
const PRICE = new RegExp(`${START}(?:(?:a )?quanto (?:que |e que )?(?:esta|ta|vale) (?:[oa] |uma? |1 )?|(?:(?:me )?(?:diz|diga|fala) |qual (?:e )?)?a? ?(?:cotacao|cambio) d[oae] )${COIN}(?: (?:hoje|agora))?(?: (?:em|para) ${COIN})?${END}`);
const AMOUNT = new RegExp(`${START}(?:quanto (?:que |e que )?(?:e|sao|da|dao|fica|ficam|vale|valem) |(?:converte|converta|converter|passa|passe) )(\\d[\\d.]*(?:,\\d+)?|\\d+\\.\\d{1,2}) ${COIN} (?:em|para|pra) ${COIN}${END}`);

/** "1.500,50" e "1500.5". Um ponto antes de três algarismos separa milhares, como se escreve em português. */
function amountOf(said: string): number | undefined {
  const value = Number(/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(said) || said.includes(",") ? said.replaceAll(".", "").replace(",", ".") : said);
  return Number.isFinite(value) && value > 0 && value < 1e12 ? value : undefined;
}

/** Também as moedas e as formas que ficam para o modelo. O câmbio de outro dia não: a ferramenta só tem o último. */
const VALUE = new RegExp(`${START}(?:(?:a )?quanto (?:que |e que )?(?:esta|ta|vale) (?:[oa] |uma? |1 )?|(?:(?:me )?(?:diz|diga|fala) |qual (?:e )?)?a? ?(?:cotacao|cambio) d[oae] )(?:${COINS.map(({ said }) => said).join("|")}|francos?|pesos?|coroas?|(?:y|i)uans?|rublos?|rupias?|wons?|zlotys?|kwanzas?|meticais|metical)(?![a-z])(?! (?:madrid|sociedad|betis))`);
const OTHER_DAY = /\b(?:(?:19|20)\d\d|ontem|anteontem|semana|mes|ano|vai|previsao)\b/;
const flat = (message: string) => message.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Pergunta por uma moeda: a resposta vem da ferramenta do câmbio, e não de uma pesquisa, que traz valores sem data. */
export function asksRate(message: string): boolean {
  const said = flat(message);
  return said.length <= 200 && VALUE.test(said) && !OTHER_DAY.test(said);
}

export interface CurrencyAsk { readonly from: string; readonly to: readonly string[]; readonly amount?: number }

/** Só as perguntas simples. O resto é com o modelo, que tem a ferramenta. `home` é a moeda de onde a pessoa vive. */
export function currencyAsk(message: string, home: string | undefined): CurrencyAsk | undefined {
  if (message.length > 120) return undefined;
  const said = flat(message);
  const counted = AMOUNT.exec(said);
  if (counted) {
    const [amount, from, to] = [amountOf(counted[1]!), codeOf(counted[2]), codeOf(counted[3])];
    return amount && from && to && from !== to ? { from, to: [to], amount } : undefined;
  }
  const asked = PRICE.exec(said);
  const from = codeOf(asked?.[1]);
  if (!from) return undefined;
  const to = codeOf(asked?.[2]);
  if (to) return to === from ? undefined : { from, to: [to] };
  // Quem vive com euros e pergunta pelo euro quer sabê-lo noutras moedas.
  return { from, to: home && home !== from ? [home] : ["USD", "EUR", "BRL"].filter((code) => code !== from) };
}

const shown = (value: number) => new Intl.NumberFormat("pt-BR", value < 1 ? { maximumSignificantDigits: 2 } : { maximumFractionDigits: 2 }).format(value);
const worth = (value: number, code: string) => `${shown(value)} ${shown(value) === "1" ? coin(code).one : coin(code).many}`;

/** A fonte data às vezes do dia seguinte a taxa que já publicou. Um dia que ainda não chegou não se diz. */
export const isAhead = (date: string, zone: string, now = Date.now()): boolean => date > new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(now);

/** "de hoje", "de ontem", "de 28 de dezembro". */
export function dayOfRate(date: string, zone: string, now = Date.now()): string {
  const day = (at: number) => new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(at);
  if (isAhead(date, zone, now)) return "mais recente";
  if (date === day(now)) return "de hoje";
  if (date === day(now - DAY)) return "de ontem";
  return `de ${new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", timeZone: "UTC" }).format(Date.parse(date))}`;
}

export function currencyReply({ from, amount }: CurrencyAsk, rates: readonly Rate[], zone: string, now = Date.now()): string {
  const values = rates.map(({ rate, to }) => worth(rate * (amount ?? 1), to)).join(" e ");
  const oldest = rates.map(({ date }) => date).sort()[0]!;
  const source = `pelo câmbio de referência ${dayOfRate(oldest, zone, now)}`;
  return amount === undefined ? `${coin(from).the} ${coin(from).one} está em ${values}, ${source}.` : `${worth(amount, from)} ${amount === 1 ? "é" : "são"} ${values}, ${source}.`;
}

const MONEY: Readonly<Record<string, string>> = { Portugal: "EUR", Brasil: "BRL" };
export const moneyOf = (country: string | undefined): string | undefined => country && MONEY[country];
