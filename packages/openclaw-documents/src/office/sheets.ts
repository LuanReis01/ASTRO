/** As folhas de uma planilha, com o que o Excel mostra em cada célula e a conta que lá está. */
import { GENERAL, show, type Format } from "../make/cells.ts";
import { letters } from "../make/formula.ts";
import type { OfficePart } from "../office.ts";
import type { Package } from "./package.ts";
import { walk } from "./xml.ts";

const PART = 6000;
/** Cerca de 300 leituras. Uma folha maior do que isto não se lê numa conversa. */
const MAX_LETTERS = 10_000_000;
const MAX_ROWS = 1_048_576;
const MAX_COLUMNS = 16_384;

type Look = Format | "time" | "datetime" | "duration";

/** O formato de um número, a partir do código do Excel: '#,##0.00\ "€"' é dinheiro, "dd/mm/yyyy" é um dia. */
export function lookOf(id: number, code: string | undefined): Look {
  if (code === undefined) {
    if (id >= 14 && id <= 17) return { kind: "date", decimals: 0 };
    if ((id >= 18 && id <= 21) || id === 45 || id === 47) return "time";
    if (id === 22) return "datetime";
    if (id === 46) return "duration";
    if (id === 9 || id === 10) return { kind: "percent", decimals: id === 10 ? 2 : 0 };
    if (id === 1 || id === 2) return { kind: "number", decimals: id === 2 ? 2 : 0 };
    if (id === 3 || id === 4 || (id >= 37 && id <= 40)) return { kind: "number", decimals: id === 4 || id > 38 ? 2 : 0, thousands: true };
    return GENERAL;
  }
  const first = code.split(";")[0]!;
  const currency = /R\$|US\$|€|£|\$(?!-)/.exec(first.replace(/\[\$([^\]-]*)[^\]]*\]/g, "$1"))?.[0];
  // Sem o texto entre aspas nem as cores, o que sobra são os sinais do formato.
  const signs = first.replace(/"[^"]*"|\\.|_.|\*./g, "").replace(/\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, "");
  if (/\[[hms]+\]/i.test(signs)) return "duration";
  const [day, hour] = [/[dy]/i.test(signs) || /m{3,}/i.test(signs) || (/m/i.test(signs) && !/[hs]/i.test(signs)), /[hs]/i.test(signs)];
  if (day) return hour ? "datetime" : { kind: "date", decimals: 0 };
  if (hour) return "time";
  if (!/[0#?]/.test(signs)) return GENERAL;
  const decimals = /\.([0#?]+)/.exec(signs)?.[1]!.length ?? 0;
  // Fração e notação científica: melhor o número inteiro do que mal arredondado.
  if (/E[+-]|\//i.test(signs) || /[0#?],+(?:\.|$|\s)/.test(signs)) return GENERAL;
  if (signs.includes("%")) return { kind: "percent", decimals };
  if (currency) return { kind: "money", decimals, thousands: true, currency };
  return { kind: "number", decimals, ...(signs.includes(",") && { thousands: true }) };
}

const two = (n: number) => String(n).padStart(2, "0");
function clock(value: number, whole: boolean): string {
  const seconds = Math.round((whole ? value : value - Math.floor(value)) * 86_400);
  const rest = seconds % 60;
  return `${two(Math.floor(seconds / 3600))}:${two(Math.floor(seconds / 60) % 60)}${rest ? `:${two(rest)}` : ""}`;
}

/** O dia zero do Excel dos Mac antigos é quatro anos depois. */
export function display(value: number, look: Look, from1904 = false): string {
  const day = from1904 ? value + 1462 : value;
  const date = () => show(day, { kind: "date", decimals: 0 });
  if (look === "duration") return value < 0 ? `-${clock(-value, true)}` : clock(value, true);
  if (look === "time") return value >= 1 ? `${date()} ${clock(value, false)}` : clock(value, false);
  if (look === "datetime") return `${date()} ${clock(value, false)}`;
  if (look.kind === "general") return String(Number(value.toPrecision(15))).replace(".", ",");
  return show(look.kind === "date" ? day : value, look);
}

async function looks(xml: string | undefined): Promise<Look[]> {
  const codes = new Map<number, string>();
  const list: Look[] = [];
  let inside = false;
  if (xml) {
    walk(xml, {
      open(name, attribute) {
        if (name === "numFmt") codes.set(Number(attribute("numFmtId")), attribute("formatCode") ?? "");
        else if (name === "cellXfs") inside = true;
        else if (name === "xf" && inside) { const id = Number(attribute("numFmtId") ?? 0); list.push(lookOf(id, codes.get(id))); }
      },
      close(name) { if (name === "cellXfs") inside = false; },
      text() {},
    });
  }
  return list;
}

/** Os textos que as células partilham. */
function strings(xml: string | undefined): string[] {
  const list: string[] = [];
  let [reading, phonetic, now] = [false, false, ""];
  if (xml) {
    walk(xml, {
      open(name) { if (name === "si") now = ""; else if (name === "rPh") phonetic = true; else if (name === "t") reading = !phonetic; },
      close(name) { if (name === "si") list.push(now); else if (name === "rPh") phonetic = false; else if (name === "t") reading = false; },
      text(text) { if (reading) now += text; },
    });
  }
  return list;
}

const clean = (text: string) => text.replace(/\s+/g, " ").trim().replaceAll("|", "\\|");

function place(ref: string | undefined): { column: number; row: number } | undefined {
  const found = /^([A-Z]{1,3})(\d{1,7})$/.exec(ref ?? "");
  if (!found) return undefined;
  const column = [...found[1]!].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);
  const row = Number(found[2]);
  return column <= MAX_COLUMNS && row >= 1 && row <= MAX_ROWS ? { column, row } : undefined;
}

interface Grid { readonly rows: Map<number, Map<number, string>>; readonly columns: Set<number>; readonly missing: boolean }

function gridOf(xml: string, shared: readonly string[], styles: readonly Look[], from1904: boolean): Grid {
  const rows = new Map<number, Map<number, string>>();
  const columns = new Set<number>();
  let [row, column, type, style, value, formula, missing] = [0, 0, "", 0, "", "", false];
  let into: "value" | "formula" | undefined;
  let phonetic = false;
  walk(xml, {
    open(name, attribute) {
      if (name === "row") { row = Math.min(MAX_ROWS, Number(attribute("r")) || row + 1); column = 0; }
      else if (name === "c") {
        const at = place(attribute("r"));
        [row, column] = at ? [at.row, at.column] : [row, Math.min(MAX_COLUMNS, column + 1)];
        [type, style, value, formula] = [attribute("t") ?? "n", Number(attribute("s") ?? 0), "", ""];
      } else if (name === "v" || (name === "t" && !phonetic)) into = "value";
      else if (name === "f") into = "formula";
      else if (name === "rPh") phonetic = true;
    },
    text(text) { if (into === "value") value += text; else if (into === "formula") formula += text; },
    close(name) {
      if (name === "v" || name === "t" || name === "f") { into = undefined; return; }
      if (name === "rPh") phonetic = false;
      if (name !== "c") return;
      let text = value;
      if (type === "s") text = shared[Number(value)] ?? "";
      else if (type === "b") text = value === "1" ? "Sim" : "Não";
      else if (type === "n" && value !== "" && Number.isFinite(Number(value))) text = display(Number(value), styles[style] ?? GENERAL, from1904);
      text = clean(text);
      if (formula) {
        if (value === "") missing = true;
        text = `${text || "?"} (=${clean(formula)})`;
      }
      if (!text) return;
      let cells = rows.get(row);
      if (!cells) rows.set(row, cells = new Map());
      cells.set(column, text);
      columns.add(column);
    },
  });
  return { rows, columns, missing };
}

export async function readSheets(file: Package): Promise<OfficePart[]> {
  const book = await file.part(file.main);
  if (book === undefined) throw new Error("sem folhas");
  const sheets: Array<{ name: string; id: string; hidden: boolean }> = [];
  let from1904 = false;
  walk(book, {
    open(name, attribute) {
      if (name === "sheet") sheets.push({ name: attribute("name") ?? "", id: attribute("r:id") ?? attribute("id") ?? "", hidden: (attribute("state") ?? "visible") !== "visible" });
      else if (name === "workbookPr") from1904 = /^(?:1|true)$/.test(attribute("date1904") ?? "");
    },
    close() {}, text() {},
  });
  const links = await file.links(file.main);
  const linked = (type: string) => links.find((link) => link.type === type)?.target;
  const styles = await looks(await file.part(linked("styles") ?? ""));
  const shared = strings(await file.part(linked("sharedStrings") ?? ""));
  const parts: OfficePart[] = [];
  let left = MAX_LETTERS;
  for (const { name, id, hidden } of sheets) {
    const title = `Folha "${clean(name)}"${hidden ? " (escondida)" : ""}`;
    const link = links.find((one) => one.id === id);
    const xml = link?.type === "worksheet" ? await file.part(link.target) : undefined;
    if (xml === undefined) { parts.push({ title, text: "(só um gráfico, que não consigo ver)" }); continue; }
    const { rows, columns, missing } = gridOf(xml, shared, styles, from1904);
    if (rows.size === 0) { parts.push({ title, text: "(vazia)" }); continue; }
    const order = [...columns].sort((a, b) => a - b);
    const head = `${missing ? "(Um ? é uma conta que o arquivo traz sem o resultado.)\n" : ""}| Linha | ${order.map(letters).join(" | ")} |`;
    let now = head;
    for (const row of [...rows.keys()].sort((a, b) => a - b)) {
      const cells = rows.get(row)!;
      const line = `| ${row} | ${order.map((column) => cells.get(column) ?? "").join(" | ")} |`;
      if (now.length > head.length && now.length + line.length > PART) { parts.push({ title, text: now }); now = head; }
      now += `\n${line}`;
      left -= line.length;
      if (left < 0) { parts.push({ title, text: `${now}\n[O resto do arquivo é grande demais para ler aqui]` }); return parts; }
    }
    parts.push({ title, text: now });
  }
  if (!parts.length) throw new Error("sem folhas");
  return parts;
}
