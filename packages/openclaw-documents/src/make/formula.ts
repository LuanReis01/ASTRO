/**
 * As contas de uma tabela. Faz-se aqui o cálculo, e não só no Excel: o iPhone, a página e um PDF não
 * calculam nada, e uma conta que não se sabe fazer volta ao modelo em vez de chegar errada à pessoa.
 */
import { GENERAL, round, type Format, type Typed, type Value } from "./cells.ts";

export interface Place { readonly sheet?: string; readonly col: number; readonly row: number }
interface Range { readonly from: Place; readonly to: Place }
export type Node =
  | { readonly t: "value"; readonly value: number | string | boolean }
  | { readonly t: "ref"; readonly at: Place }
  | { readonly t: "range"; readonly range: Range }
  | { readonly t: "call"; readonly name: string; readonly args: readonly Node[] }
  | { readonly t: "both"; readonly op: string; readonly a: Node; readonly b: Node }
  | { readonly t: "minus" | "percent"; readonly a: Node };

/** O que está errado na conta, em palavras que o modelo possa corrigir. */
export class BadFormula extends Error {}

/** As outras tabelas, vistas de uma célula. */
export interface Book {
  cell(at: Place): Typed;
  /** A última linha de uma folha, ou nada se não existir. */
  lastRow(sheet: string | undefined): number | undefined;
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();
/** O Excel guarda os nomes em inglês. Quem o abre em português vê-os em português. */
const PORTUGUESE: Readonly<Record<string, string>> = {
  SOMA: "SUM", MEDIA: "AVERAGE", MINIMO: "MIN", MAXIMO: "MAX", CONTAR: "COUNT", "CONT.NUM": "COUNT", "CONTAR.VAL": "COUNTA", "CONT.VALORES": "COUNTA",
  ARRED: "ROUND", SE: "IF", "SOMA.SE": "SUMIF", SOMASE: "SUMIF", "CONTAR.SE": "COUNTIF", "CONT.SE": "COUNTIF", E: "AND", OU: "OR", "SE.ERRO": "IFERROR", SEERRO: "IFERROR",
};
/** Quantos argumentos leva cada uma. */
const FUNCTIONS: Readonly<Record<string, readonly [least: number, most: number]>> = {
  SUM: [1, 30], AVERAGE: [1, 30], MIN: [1, 30], MAX: [1, 30], COUNT: [1, 30], COUNTA: [1, 30], ROUND: [1, 2], ABS: [1, 1],
  IF: [2, 3], IFERROR: [2, 2], SUMIF: [2, 3], COUNTIF: [2, 2], AND: [1, 30], OR: [1, 30],
};
/** Sem nada entre parênteses, valem para o que está por cima, na mesma coluna. */
const ABOVE = new Set(["SUM", "AVERAGE", "MIN", "MAX", "COUNT", "COUNTA"]);
const MAX_LENGTH = 500;

export const letters = (col: number): string => (col > 26 ? letters(Math.floor((col - 1) / 26)) : "") + String.fromCharCode(65 + (col - 1) % 26);
const column = (name: string) => [...name.toUpperCase()].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);
const quoted = (sheet: string | undefined) => (sheet === undefined ? "" : `'${sheet.replaceAll("'", "''")}'!`);
export const address = ({ sheet, col, row }: Place) => `${quoted(sheet)}${letters(col)}${row}`;

const TOKEN = /\s*(?:(?<number>\d+(?:\.\d+)?)|(?<text>"(?:[^"]|"")*")|(?<sheet>'(?:[^']|'')+'!|[\p{L}_][\p{L}\p{N}_]*!)|(?<ref>\$?[A-Za-z]{1,3}\$?\d+(?![\p{L}\p{N}(]))|(?<name>\$?[\p{L}][\p{L}.]*)|(?<op><=|>=|<>|[-+*/^&=<>%(),:]))/uy;

type Token = { readonly kind: "number" | "text" | "sheet" | "ref" | "name" | "op"; readonly text: string };

function tokens(source: string): Token[] {
  // Num Excel em português, os argumentos separam-se com ponto e vírgula e a vírgula é decimal.
  const text = source.includes(";") ? source.replace(/"[^"]*"|(\d),(?=\d)|;/g, (all, digit: string | undefined) => (all === ";" ? "," : digit === undefined ? all : `${digit}.`)) : source;
  const found: Token[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.trimEnd().length) {
    const at = TOKEN.lastIndex;
    const groups = TOKEN.exec(text)?.groups;
    if (!groups) throw new BadFormula(`não percebo "${text.slice(at, at + 12).trim()}"`);
    const [kind, value] = Object.entries(groups).find(([, one]) => one !== undefined)!;
    found.push({ kind: kind as Token["kind"], text: value! });
  }
  return found;
}

/** `here` resolve o que depende da célula: uma coluna sem linha é a desta linha, e SUM() soma o que está por cima. */
export function parseFormula(source: string, here: Place, book: Pick<Book, "lastRow">): Node {
  if (source.length > MAX_LENGTH) throw new BadFormula("a conta é longa demais");
  const list = tokens(source.replace(/^=/, ""));
  let at = 0;
  const peek = () => list[at]?.text;
  const take = (text: string) => { if (peek() !== text) return false; at += 1; return true; };
  const need = (text: string) => { if (!take(text)) throw new BadFormula(`falta "${text}"`); };

  const place = (token: Token, sheet: string | undefined): { at: Place; whole: boolean } => {
    const [, col, row] = /^\$?([A-Za-z]{1,3})\$?(\d+)?$/.exec(token.text) ?? [];
    if (col === undefined) throw new BadFormula(`não conheço "${token.text}"`);
    return { at: { ...(sheet !== undefined && { sheet }), col: column(col), row: row === undefined ? here.row : Number(row) }, whole: row === undefined };
  };

  function reference(sheet: string | undefined): Node {
    const first = list[at++];
    if (first?.kind !== "ref" && first?.kind !== "name") throw new BadFormula("falta uma célula");
    const start = place(first, sheet);
    if (!take(":")) {
      if (start.whole && sheet !== undefined) throw new BadFormula(`"${first.text}" precisa do número da linha`);
      return { t: "ref", at: start.at };
    }
    const last = list[at++];
    if (last?.kind !== "ref" && last?.kind !== "name") throw new BadFormula("falta o fim do intervalo");
    const end = place(last, sheet);
    if (start.whole !== end.whole) throw new BadFormula(`o intervalo ${first.text}:${last.text} está incompleto`);
    // B:B é a coluna toda, sem o título.
    const [top, bottom] = start.whole ? [2, Math.max(2, book.lastRow(sheet) ?? 2)] : [Math.min(start.at.row, end.at.row), Math.max(start.at.row, end.at.row)];
    const [left, right] = [Math.min(start.at.col, end.at.col), Math.max(start.at.col, end.at.col)];
    return { t: "range", range: { from: { ...start.at, col: left, row: top }, to: { ...end.at, col: right, row: bottom } } };
  }

  function call(written: string): Node {
    const name = PORTUGUESE[plain(written)] ?? plain(written);
    const limits = Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name] : undefined;
    if (!limits) throw new BadFormula(`a função ${written} não existe aqui. Há ${Object.keys(FUNCTIONS).join(", ")}`);
    const args: Node[] = [];
    if (!take(")")) {
      do args.push(compare()); while (take(","));
      need(")");
    }
    if (args.length === 0 && ABOVE.has(name)) {
      if (here.row < 3) throw new BadFormula(`${name}() precisa de linhas por cima`);
      args.push({ t: "range", range: { from: { col: here.col, row: 2 }, to: { col: here.col, row: here.row - 1 } } });
    }
    if (args.length < limits[0] || args.length > limits[1]) throw new BadFormula(`${name} não leva ${args.length} argumentos`);
    return { t: "call", name, args };
  }

  function single(): Node {
    const token = list[at];
    if (!token) throw new BadFormula("a conta está incompleta");
    if (take("-")) return { t: "minus", a: single() };
    if (take("+")) return single();
    if (take("(")) { const inside = compare(); need(")"); return inside; }
    if (token.kind === "number") { at += 1; return { t: "value", value: Number(token.text) }; }
    if (token.kind === "text") { at += 1; return { t: "value", value: token.text.slice(1, -1).replaceAll('""', '"') }; }
    if (token.kind === "sheet") {
      at += 1;
      const wanted = token.text.slice(0, -1).replace(/^'|'$/g, "").replaceAll("''", "'");
      if (book.lastRow(wanted) === undefined) throw new BadFormula(`não há uma folha chamada "${wanted}"`);
      return reference(wanted);
    }
    if (token.kind === "name" && list[at + 1]?.text === "(") { at += 2; return call(token.text); }
    if (/^(?:TRUE|VERDADEIRO)$/i.test(token.text)) { at += 1; return { t: "value", value: true }; }
    if (/^(?:FALSE|FALSO)$/i.test(token.text)) { at += 1; return { t: "value", value: false }; }
    if (token.kind === "ref" || token.kind === "name") return reference(undefined);
    throw new BadFormula(`não esperava "${token.text}"`);
  }
  const share = (): Node => { let a = single(); while (take("%")) a = { t: "percent", a }; return a; };
  const chain = (next: () => Node, ...ops: string[]) => (): Node => {
    let a = next();
    for (let op = ops.find(take); op !== undefined; op = ops.find(take)) a = { t: "both", op, a, b: next() };
    return a;
  };
  const compare = chain(chain(chain(chain(chain(share, "^"), "*", "/"), "+", "-"), "&"), "=", "<>", "<=", ">=", "<", ">");

  const tree = compare();
  if (at < list.length) throw new BadFormula(`não esperava "${peek()}"`);
  return tree;
}

const RANK: Readonly<Record<string, number>> = { "=": 1, "<>": 1, "<=": 1, ">=": 1, "<": 1, ">": 1, "&": 2, "+": 3, "-": 3, "*": 4, "/": 4, "^": 5 };

/** A conta tal como fica no ficheiro, com todas as células escritas por inteiro. */
export function writeFormula(node: Node): string {
  switch (node.t) {
    case "value": return typeof node.value === "string" ? `"${node.value.replaceAll('"', '""')}"` : typeof node.value === "boolean" ? String(node.value).toUpperCase() : String(node.value);
    case "ref": return address(node.at);
    case "range": return `${address(node.range.from)}:${letters(node.range.to.col)}${node.range.to.row}`;
    case "call": return `${node.name}(${node.args.map(writeFormula).join(",")}${node.name === "ROUND" && node.args.length === 1 ? ",0" : ""})`;
    case "minus": return `-${node.a.t === "both" ? `(${writeFormula(node.a)})` : writeFormula(node.a)}`;
    case "percent": return `${node.a.t === "both" || node.a.t === "minus" ? `(${writeFormula(node.a)})` : writeFormula(node.a)}%`;
    case "both": {
      const side = (one: Node, right: boolean) => {
        const text = writeFormula(one);
        return one.t === "both" && (RANK[one.op]! < RANK[node.op]! || (right && RANK[one.op] === RANK[node.op])) ? `(${text})` : text;
      };
      return `${side(node.a, false)}${node.op}${side(node.b, true)}`;
    }
  }
}

const isNumber = (value: Value): value is number => typeof value === "number";
const show = (value: Value) => (value === undefined ? "" : typeof value === "boolean" ? String(value).toUpperCase() : String(value));

function toNumber(value: Value): number {
  if (value === undefined) return 0;
  if (typeof value === "boolean") return Number(value);
  if (isNumber(value)) return value;
  throw new BadFormula(`"${value.slice(0, 30)}" não é um número`);
}
const toTruth = (value: Value): boolean => (typeof value === "boolean" ? value : toNumber(value) !== 0);

function compareValues(op: string, a: Value, b: Value): boolean {
  const kind = (value: Value) => (typeof value === "string" ? 1 : typeof value === "boolean" ? 2 : 0);
  // Uma célula vazia é igual a zero e a texto nenhum.
  const [x, y] = [a ?? (typeof b === "string" ? "" : 0), b ?? (typeof a === "string" ? "" : 0)];
  const order = kind(x) !== kind(y) ? kind(x) - kind(y) : typeof x === "string" ? x.toLowerCase().localeCompare((y as string).toLowerCase()) : Number(x) - Number(y);
  return op === "=" ? order === 0 : op === "<>" ? order !== 0 : op === "<" ? order < 0 : op === ">" ? order > 0 : op === "<=" ? order <= 0 : order >= 0;
}

/** O critério de SUMIF e COUNTIF: "Mercado", ">10". */
function matcher(wanted: Value): (value: Value) => boolean {
  const [, op = "=", rest = ""] = typeof wanted === "string" ? /^(<=|>=|<>|=|<|>)?(.*)$/s.exec(wanted)! : ["", "=", ""];
  if (/[*?~]/.test(rest)) throw new BadFormula("os critérios com * ou ? não são aceites aqui");
  const target: Value = typeof wanted !== "string" ? wanted : /^-?\d+(?:[.,]\d+)?$/.test(rest) ? Number(rest.replace(",", ".")) : rest;
  return (value) => {
    if (value === undefined) return op === "<>" ? target !== "" : false;
    return typeof value === typeof target ? compareValues(op, value, target) : op === "<>";
  };
}

function* cellsOf({ from, to }: Range): Generator<Place> {
  for (let row = from.row; row <= to.row; row++) for (let col = from.col; col <= to.col; col++) yield { ...from, col, row };
}

export function evaluate(node: Node, book: Book): Value {
  const one = (part: Node): Value => {
    if (part.t === "range") throw new BadFormula("um intervalo só serve dentro de uma função");
    return evaluate(part, book);
  };
  const many = (part: Node): Value[] => (part.t === "range" ? [...cellsOf(part.range)].map((at) => book.cell(at).value) : [one(part)]);
  switch (node.t) {
    case "value": return node.value;
    case "ref": return book.cell(node.at).value;
    case "range": return one(node);
    case "minus": return -toNumber(one(node.a));
    case "percent": return toNumber(one(node.a)) / 100;
    case "both": {
      const [a, b] = [one(node.a), one(node.b)];
      if (node.op === "&") return show(a) + show(b);
      if (RANK[node.op] === 1) return compareValues(node.op, a, b);
      const [x, y] = [toNumber(a), toNumber(b)];
      if (node.op === "/" && y === 0) throw new BadFormula("divide por zero. Use IF para o evitar");
      const result = node.op === "+" ? x + y : node.op === "-" ? x - y : node.op === "*" ? x * y : node.op === "/" ? x / y : x ** y;
      if (!Number.isFinite(result)) throw new BadFormula("o resultado não é um número");
      return result;
    }
    case "call": return callFunction(node.name, node.args, one, many, book);
  }
}

function callFunction(name: string, args: readonly Node[], one: (part: Node) => Value, many: (part: Node) => Value[], book: Book): Value {
  const numbers = () => {
    const all = args.flatMap(many);
    const found = all.filter(isNumber);
    // Uma soma de textos dava zero sem ninguém dar por isso.
    if (found.length === 0 && all.some((value) => typeof value === "string")) throw new BadFormula(`${name} não encontrou números, só texto como "${String(all.find((value) => typeof value === "string")).slice(0, 30)}"`);
    return found;
  };
  switch (name) {
    case "SUM": return numbers().reduce((sum, value) => sum + value, 0);
    case "MIN": return numbers().reduce((least, value) => Math.min(least, value), Infinity) || 0;
    case "MAX": return numbers().reduce((most, value) => Math.max(most, value), -Infinity) || 0;
    case "AVERAGE": {
      const found = numbers();
      if (found.length === 0) throw new BadFormula("AVERAGE não tem números para a média. Use IFERROR se a tabela ainda está vazia");
      return found.reduce((sum, value) => sum + value, 0) / found.length;
    }
    case "COUNT": return args.flatMap(many).filter(isNumber).length;
    case "COUNTA": return args.flatMap(many).filter((value) => value !== undefined).length;
    case "ROUND": return round(toNumber(one(args[0]!)), args[1] ? toNumber(one(args[1])) : 0);
    case "ABS": return Math.abs(toNumber(one(args[0]!)));
    case "IF": return toTruth(one(args[0]!)) ? one(args[1]!) : args[2] ? one(args[2]) : false;
    case "AND": return args.flatMap(many).filter((value) => value !== undefined).every(toTruth);
    case "OR": return args.flatMap(many).filter((value) => value !== undefined).some(toTruth);
    case "IFERROR":
      try {
        return one(args[0]!);
      } catch (error) {
        if (error instanceof BadFormula) return one(args[1]!);
        throw error;
      }
    case "COUNTIF": return many(args[0]!).filter(matcher(one(args[1]!))).length;
    case "SUMIF": {
      const [where, wanted, what = where!] = args;
      if (where!.t !== "range" || what.t !== "range") throw new BadFormula("SUMIF precisa de intervalos, como SUMIF(A2:A9,\"Mercado\",B2:B9)");
      const fits = matcher(one(wanted!));
      // Como no Excel, o que se soma tem a forma do que se procura.
      const { col, row } = what.range.from;
      let sum = 0;
      for (const at of cellsOf(where!.range)) {
        const value = fits(book.cell(at).value) ? book.cell({ ...what.range.from, col: col + at.col - where!.range.from.col, row: row + at.row - where!.range.from.row }).value : undefined;
        if (isNumber(value)) sum += value;
      }
      return sum;
    }
  }
  throw new BadFormula(`a função ${name} não existe aqui`);
}

const loose = (decimals: number): Format => ({ kind: "number", decimals, thousands: true });

/** Uma soma de euros é em euros, e uma parte de um todo é um número simples. */
export function formatOf(node: Node, book: Book): Format {
  const first = (parts: readonly Node[]): Format => {
    const all = parts.map((part) => formatOf(part, book));
    const best = all.find(({ kind }) => kind !== "general" && kind !== "number") ?? all.find(({ kind }) => kind === "number") ?? GENERAL;
    const decimals = Math.max(...all.filter(({ kind }) => kind === best.kind).map((one) => one.decimals), 0);
    return { ...best, decimals };
  };
  switch (node.t) {
    case "value": return typeof node.value === "number" ? { kind: "number", decimals: (String(node.value).split(".")[1] ?? "").length } : GENERAL;
    case "ref": return book.cell(node.at).format;
    case "range": return first([...cellsOf(node.range)].map((at) => ({ t: "ref", at })));
    case "minus": return formatOf(node.a, book);
    case "percent": return loose(2);
    case "call":
      if (node.name.startsWith("COUNT")) return { kind: "number", decimals: 0 };
      if (node.name === "AND" || node.name === "OR") return GENERAL;
      if (node.name === "SUMIF") return formatOf(node.args[2] ?? node.args[0]!, book);
      if (node.name === "IF") return first(node.args.slice(1));
      if (node.name === "ROUND") {
        const format = formatOf(node.args[0]!, book);
        return format.kind === "number" && (node.args[1]?.t === "value" || !node.args[1]) ? { ...format, decimals: Math.max(0, Number(node.args[1]?.t === "value" ? node.args[1].value : 0)) } : format;
      }
      if (node.name === "AVERAGE") { const format = first(node.args); return format.kind === "number" ? { ...format, decimals: Math.max(2, format.decimals) } : format; }
      return first(node.args);
    case "both": {
      if (RANK[node.op]! <= 2) return GENERAL;
      const [a, b] = [formatOf(node.a, book), formatOf(node.b, book)];
      if (node.op === "+" || node.op === "-") return a.kind === "date" && b.kind === "date" ? { kind: "number", decimals: 0 } : first([node.a, node.b]);
      if (node.op === "/" && b.kind === a.kind) return loose(2);
      if (a.kind === "money") return a;
      if (b.kind === "money" && node.op === "*") return b;
      return loose(node.op === "*" && a.kind !== "percent" && b.kind !== "percent" ? Math.min(4, a.decimals + b.decimals) : 2);
    }
  }
}
