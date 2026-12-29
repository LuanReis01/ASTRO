/** O que uma célula escrita em português quer dizer: 1.234,50 € é um número, 12/01/2027 é um dia. */

export type Value = number | string | boolean | undefined;

export interface Format {
  readonly kind: "general" | "number" | "money" | "percent" | "date";
  readonly decimals: number;
  readonly thousands?: boolean;
  readonly currency?: string;
}
export interface Typed { readonly value: Value; readonly format: Format }

export const GENERAL: Format = { kind: "general", decimals: 0 };
const DAY = 86_400_000;
/** O dia zero do Excel. */
const EPOCH = Date.UTC(1899, 11, 30);
const BEFORE = new Set(["R$", "US$", "$", "£"]);
const SIGN = "€|R\\$|US\\$|\\$|£|EUR|BRL";
const MONEY = new RegExp(`^(-?)\\s*(${SIGN})\\s*(-?)\\s*(\\d[\\d.,\\s]*)$|^(-?)\\s*(\\d[\\d.,\\s]*?)\\s*(${SIGN})$`);
const NAMES: Readonly<Record<string, string>> = { EUR: "€", BRL: "R$" };

/** Um número com as regras daqui: o ponto separa milhares e a vírgula as casas decimais. O estilo inglês só vale quando não há dúvida. */
function readNumber(text: string): { value: number; decimals: number; thousands: boolean } | undefined {
  const make = (whole: string, rest = "", thousands = false) => ({ value: Number(`${whole}.${rest || "0"}`), decimals: rest.length, thousands });
  let found = /^(-?\d{1,3}(?:\.\d{3})+)(?:,(\d+))?$/.exec(text);
  if (found) return make(found[1]!.replaceAll(".", ""), found[2], true);
  found = /^(-?\d{1,3}(?:,\d{3})+)\.(\d+)$/.exec(text);
  if (found) return make(found[1]!.replaceAll(",", ""), found[2], true);
  found = /^(-?\d+)(?:[.,](\d+))?$/.exec(text);
  // Um código postal, um NIF com zeros à frente ou um IBAN não são quantidades.
  if (!found || /^-?0\d/.test(text) || found[1]!.length > 15) return undefined;
  return make(found[1]!, found[2]);
}

function readDate(text: string): number | undefined {
  const local = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const [year, month, day] = local ? [Number(local[3]), Number(local[2]), Number(local[1])] : iso ? [Number(iso[1]), Number(iso[2]), Number(iso[3])] : [];
  if (year === undefined || month === undefined || day === undefined || year < 1900) return undefined;
  const at = new Date(Date.UTC(year, month - 1, day));
  return at.getUTCMonth() === month - 1 && at.getUTCDate() === day ? (at.getTime() - EPOCH) / DAY : undefined;
}

export function readCell(raw: string): Typed {
  const text = raw.replace(/[\u00a0\u202f]/g, " ").replace(/−/g, "-").trim();
  if (text === "") return { value: undefined, format: GENERAL };
  const money = MONEY.exec(text);
  if (money) {
    const minus = money[1] || money[3] || money[5];
    const read = readNumber((money[4] ?? money[6]!).replace(/\s(?=\d{3}(?!\d))/g, "").trim());
    const sign = money[2] ?? money[7]!;
    if (read) return { value: minus ? -read.value : read.value, format: { kind: "money", decimals: Math.max(2, read.decimals), thousands: true, currency: NAMES[sign] ?? sign } };
  }
  const percent = /^(-?[\d.,]+)\s*%$/.exec(text);
  const share = percent && readNumber(percent[1]!);
  if (share) return { value: Number((share.value / 100).toPrecision(15)), format: { kind: "percent", decimals: share.decimals } };
  const date = readDate(text);
  if (date !== undefined) return { value: date, format: { kind: "date", decimals: 0 } };
  const number = readNumber(text);
  if (number) return { value: number.value, format: { kind: "number", decimals: number.decimals, ...(number.thousands && { thousands: true }) } };
  return { value: raw.trim(), format: GENERAL };
}

/** Meio para cima e longe do zero, como o Excel. */
export function round(value: number, decimals: number): number {
  const scale = 10 ** decimals;
  return Math.sign(value) * Math.round(Number((Math.abs(value) * scale).toPrecision(15))) / scale;
}

function digits(value: number, decimals: number, thousands: boolean): string {
  const [whole = "0", rest] = Math.abs(round(value, decimals)).toFixed(decimals).split(".");
  return (thousands ? whole.replace(/\B(?=(\d{3})+$)/g, ".") : whole) + (rest ? `,${rest}` : "");
}

/** Como a célula se lê. O Excel mostra o mesmo a quem o tem em português. */
export function show(value: Value, { kind, decimals, thousands = false, currency = "€" }: Format): string {
  if (value === undefined) return "";
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  if (typeof value === "string") return value;
  if (kind === "date") {
    const day = new Date(EPOCH + Math.floor(value) * DAY);
    return [day.getUTCDate(), day.getUTCMonth() + 1].map((n) => String(n).padStart(2, "0")).join("/") + `/${day.getUTCFullYear()}`;
  }
  const minus = round(kind === "percent" ? value * 100 : value, decimals) < 0 ? "-" : "";
  if (kind === "percent") return `${minus}${digits(value * 100, decimals, false)}%`;
  if (kind === "money") return BEFORE.has(currency) ? `${minus}${currency} ${digits(value, decimals, true)}` : `${minus}${digits(value, decimals, true)} ${currency}`;
  return minus + digits(value, decimals, thousands);
}

/** O mesmo, na linguagem do Excel. */
export function excelFormat({ kind, decimals, thousands, currency = "€" }: Format): string | undefined {
  const rest = decimals > 0 ? `.${"0".repeat(decimals)}` : "";
  switch (kind) {
    case "general": return undefined;
    case "date": return "dd/mm/yyyy";
    case "percent": return `0${rest}%`;
    case "money": return BEFORE.has(currency) ? `"${currency}"\\ #,##0${rest}` : `#,##0${rest}\\ "${currency}"`;
    case "number": return thousands ? `#,##0${rest}` : `0${rest}`;
  }
}
