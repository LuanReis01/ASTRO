/** Lê o Markdown que o modelo escreveu e devolve o que há para pôr no papel, já com as contas feitas. */
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import type { PhrasingContent, RootContent, Table as TableNode } from "mdast";
import { GENERAL, readCell, show, type Format, type Typed, type Value } from "./cells.ts";
import { address, BadFormula, evaluate, formatOf, letters, parseFormula, writeFormula, type Book, type Node, type Place } from "./formula.ts";

export interface Run {
  readonly text: string;
  readonly bold?: true;
  readonly italics?: true;
  readonly strike?: true;
  readonly code?: true;
  readonly link?: string;
}
export interface Cell {
  readonly value: Value;
  readonly format: Format;
  readonly formula?: string;
  /** Como se lê. */
  readonly text: string;
  readonly runs: readonly Run[];
  readonly bold: boolean;
}
export interface Table {
  readonly t: "table";
  /** O nome da folha. */
  readonly name: string;
  /** A primeira linha são os títulos. */
  readonly rows: ReadonlyArray<readonly Cell[]>;
  readonly align: ReadonlyArray<"left" | "center" | "right">;
}
export interface Item { readonly checked?: boolean; readonly blocks: readonly Block[] }
export type Block =
  | { readonly t: "heading"; readonly depth: number; readonly runs: readonly Run[] }
  | { readonly t: "text"; readonly runs: readonly Run[] }
  | { readonly t: "list"; readonly ordered: boolean; readonly start: number; readonly items: readonly Item[] }
  | { readonly t: "quote"; readonly blocks: readonly Block[] }
  | { readonly t: "code"; readonly text: string }
  | { readonly t: "rule" }
  | Table;

export interface Content {
  readonly blocks: readonly Block[];
  readonly tables: readonly Table[];
  /** O mesmo Markdown com os resultados no lugar das contas. */
  readonly shown: string;
}

/** O que o modelo tem de corrigir. */
export class BadContent extends Error {}

const MAX_CELLS = 20_000;
/** Mais fundo do que isto não é um documento, e gastava a pilha. */
const MAX_DEPTH = 12;
const LINK = /^(?:https?:|mailto:|tel:)/i;

export const textOf = (runs: readonly Run[]): string => runs.map(({ text }) => text).join("");

function runsOf(nodes: readonly PhrasingContent[], style: Omit<Run, "text"> = {}): Run[] {
  return nodes.flatMap((node): Run[] => {
    switch (node.type) {
      case "text": return [{ ...style, text: node.value }];
      case "strong": return runsOf(node.children, { ...style, bold: true });
      case "emphasis": return runsOf(node.children, { ...style, italics: true });
      case "delete": return runsOf(node.children, { ...style, strike: true });
      case "inlineCode": return [{ ...style, code: true, text: node.value }];
      case "break": return [{ ...style, text: "\n" }];
      case "link": return runsOf(node.children, LINK.test(node.url) ? { ...style, link: node.url } : style);
      // Uma imagem de fora não se vai buscar: fica o nome dela.
      case "image": return [{ ...style, text: node.alt || node.url }];
      case "html": return [{ ...style, text: /^<br\s*\/?>$/i.test(node.value) ? "\n" : node.value }];
      default: return "children" in node ? runsOf(node.children as PhrasingContent[], style) : "value" in node ? [{ ...style, text: String(node.value) }] : [];
    }
  });
}

interface Draft { readonly node: TableNode; readonly name: string; readonly raws: string[][] }

/** O Excel não aceita estes sinais nem mais de 31 letras, e não quer nomes repetidos. */
function sheetName(title: string, taken: Set<string>): string {
  const base = title.replace(/[[\]:*?/\\']+/g, " ").replace(/\s+/g, " ").trim().slice(0, 31).trim() || "Folha";
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base.slice(0, 28).trim()} ${n}`;
  taken.add(name.toLowerCase());
  return name;
}

/** As células de todas as tabelas, com cada conta feita uma vez, pela ordem em que faz falta. */
class Tables implements Book {
  readonly #drafts: readonly Draft[];
  readonly #here: Draft;
  readonly #cells: Map<string, Typed & { node?: Node }>;
  readonly #busy: Set<string>;
  constructor(drafts: readonly Draft[], here: Draft, cells: Tables["cells"] = new Map(), busy = new Set<string>()) {
    [this.#drafts, this.#here, this.#cells, this.#busy] = [drafts, here, cells, busy];
  }
  get cells() { return this.#cells; }
  get busy() { return this.#busy; }
  #find(sheet: string | undefined): Draft | undefined {
    return sheet === undefined ? this.#here : this.#drafts.find(({ name }) => name.toLowerCase() === sheet.toLowerCase());
  }
  lastRow(sheet: string | undefined): number | undefined { return this.#find(sheet)?.raws.length; }
  cell({ sheet, col, row }: Place): Typed & { node?: Node } {
    const draft = this.#find(sheet)!;
    // Quase sempre é um engano na linha, e o Excel somava zero sem dizer nada.
    if (row < 1 || row > draft.raws.length || col > draft.raws[0]!.length) throw new BadFormula(`a célula ${letters(col)}${row} está fora da tabela, que vai até ${letters(draft.raws[0]!.length)}${draft.raws.length}`);
    const raw = draft.raws[row - 1]?.[col - 1] ?? "";
    const where = address({ sheet: draft.name, col, row });
    const known = this.#cells.get(where);
    if (known) return known;
    if (row === 1 || !raw.startsWith("=")) {
      const typed = row === 1 ? { value: raw || undefined, format: GENERAL } : readCell(raw);
      this.#cells.set(where, typed);
      return typed;
    }
    if (this.#busy.has(where)) throw new BadContent(`A célula ${letters(col)}${row} da tabela "${draft.name}" depende de si própria.`);
    this.#busy.add(where);
    try {
      const book = new Tables(this.#drafts, draft, this.#cells, this.#busy);
      const node = parseFormula(raw, { col, row }, book);
      const value = evaluate(node, book);
      const typed = { value, format: this.#settle(formatOf(node, book), value, draft.raws[0]?.[col - 1] ?? ""), node };
      this.#cells.set(where, typed);
      return typed;
    } catch (error) {
      if (error instanceof BadFormula) throw new BadContent(`Na célula ${letters(col)}${row} da tabela "${draft.name}", ${raw}: ${error.message}.`);
      // Milhares de contas encadeadas gastam a pilha.
      if (error instanceof RangeError) throw new BadContent(`As contas da tabela "${draft.name}" dependem demais umas das outras.`);
      throw error;
    } finally {
      this.#busy.delete(where);
    }
  }
  #settle(format: Format, value: Value, title: string): Format {
    if (typeof value !== "number") return GENERAL;
    if (title.includes("%") && (format.kind === "number" || format.kind === "general")) return { kind: "percent", decimals: 1 };
    if (format.kind === "general" || (format.kind === "number" && Number.isInteger(value))) return { ...format, kind: "number", decimals: 0 };
    return format;
  }
}

export function readContent(source: string): Content {
  const root = fromMarkdown(source, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  const slice = (node: { position?: TableNode["position"] }) => source.slice(node.position?.start.offset, node.position?.end.offset);

  // Primeiro os nomes e o texto de todas as tabelas: uma conta pode falar de uma que vem a seguir.
  const drafts: Draft[] = [];
  const taken = new Set<string>();
  let title = "";
  let count = 0;
  const collect = (nodes: readonly RootContent[], depth: number): void => {
    if (depth > MAX_DEPTH) throw new BadContent("O texto tem listas dentro de listas a mais. Simplifique.");
    for (const node of nodes) {
      if (node.type === "heading") title = textOf(runsOf(node.children));
      else if (node.type === "table") {
        const raws = node.children.map((row) => row.children.map((cell) => {
          const raw = slice(cell).replace(/^\|/, "").replace(/(?<!\\)\|$/, "").trim();
          const formula = /^(?:\*\*|`)*(=[^=].*?)(?:\*\*|`)*$/s.exec(raw)?.[1];
          return formula === undefined ? textOf(runsOf(cell.children)).trim() : formula.replace(/\\([|*_<>])/g, "$1").trim();
        }));
        count += raws.reduce((sum, row) => sum + row.length, 0);
        if (count > MAX_CELLS) throw new BadContent(`As tabelas têm células a mais: o máximo é ${MAX_CELLS}.`);
        drafts.push({ node, name: sheetName(title, taken), raws });
      } else if ("children" in node) collect(node.children as RootContent[], depth + 1);
    }
  };
  collect(root.children, 0);

  const known: Tables["cells"] = new Map();
  const edits: Array<{ from: number; to: number; text: string }> = [];
  const tables = new Map(drafts.map((draft): [TableNode, Table] => {
    const book = new Tables(drafts, draft, known);
    const width = draft.raws[0]!.length;
    const rows = draft.node.children.map((row, r) => Array.from({ length: width }, (_, c): Cell => {
      const cell = row.children[c];
      const { value, format, node } = book.cell({ col: c + 1, row: r + 1 });
      const runs = cell ? runsOf(cell.children) : [];
      const bold = r === 0 || (runs.length > 0 && runs.every((run) => run.bold)) || /^\|?\s*\*\*=/.test(cell ? slice(cell) : "");
      if (!node) return { value, format, text: textOf(runs), runs, bold };
      const text = show(value, format);
      const at = cell!.position!;
      const lead = /^\|?\s*/.exec(slice(cell!))![0].length;
      const tail = /\s*\|?$/.exec(slice(cell!))![0].length;
      edits.push({ from: at.start.offset! + lead, to: at.end.offset! - tail, text: bold ? `**${text}**` : text.replaceAll("|", "\\|") });
      return { value, format, formula: writeFormula(node), text, runs: [{ text, ...(bold && { bold: true }) }], bold };
    }));
    const align = Array.from({ length: width }, (_, c) => {
      const set = draft.node.align?.[c];
      if (set) return set;
      const filled = rows.slice(1).map((row) => row[c]!).filter(({ value }) => value !== undefined);
      return filled.length > 0 && filled.every(({ value, format }) => typeof value === "number" && format.kind !== "date") ? "right" as const : "left" as const;
    });
    return [draft.node, { t: "table", name: draft.name, rows, align }];
  }));

  const convert = (nodes: readonly RootContent[]): Block[] => nodes.flatMap((node): Block[] => {
    switch (node.type) {
      case "heading": return [{ t: "heading", depth: node.depth, runs: runsOf(node.children) }];
      case "paragraph": return [{ t: "text", runs: runsOf(node.children) }];
      case "list": return [{ t: "list", ordered: node.ordered === true, start: node.start ?? 1, items: node.children.map((item) => ({ ...(typeof item.checked === "boolean" && { checked: item.checked }), blocks: convert(item.children) })) }];
      case "blockquote": return [{ t: "quote", blocks: convert(node.children) }];
      case "code": return [{ t: "code", text: node.value }];
      case "thematicBreak": return [{ t: "rule" }];
      case "table": return [tables.get(node)!];
      case "html": return node.value.trim().startsWith("<!--") ? [] : [{ t: "text", runs: [{ text: node.value }] }];
      default: return "children" in node ? convert(node.children as RootContent[]) : [];
    }
  });
  let shown = source;
  for (const { from, to, text } of edits.sort((a, b) => b.from - a.from)) shown = shown.slice(0, from) + text + shown.slice(to);
  return { blocks: convert(root.children), tables: [...tables.values()], shown };
}

/** Os resultados da última linha com contas de cada tabela, para o ASTRO poder dizer o total sem o calcular. */
export function totals(tables: readonly Table[]): Record<string, string> {
  const found: Array<[string, string]> = [];
  for (const { name, rows } of tables) {
    const row = rows.findLastIndex((cells) => cells.some(({ formula }) => formula !== undefined));
    if (row < 0) continue;
    rows[row]!.forEach(({ formula, value, text }, col) => {
      if (formula !== undefined && typeof value === "number") found.push([`${tables.length > 1 ? `${name}!` : ""}${letters(col + 1)}${row + 1}`, text]);
    });
  }
  return Object.fromEntries(found.slice(0, 12));
}
