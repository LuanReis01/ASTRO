import { parse } from "yaml";
import { isMarkdown, Refused } from "./names.ts";

/**
 * O que, ao abrir a nota no Obsidian, vai à Internet ou corre um programa. Uma página lida podia levar o ASTRO a
 * escrever uma imagem cujo endereço leva consigo dados da pessoa, e bastava ela abrir a nota.
 */
const PARAGRAPH = String.raw`(?:[^\n]|\n(?![ \t]*(?:\n|$)))*`;
const active = (start: string, flags = "gi") => new RegExp(start + PARAGRAPH, flags);
/** Cada um apanha o resto do parágrafo ou o bloco inteiro: mudar o endereço de uma imagem que já lá estava também conta. */
const ACTIVE: readonly RegExp[] = [
  active(String.raw`!\[\[\s*[a-z][a-z0-9+.-]*:`),
  active(String.raw`<\/?(?:script|style|iframe|frame|object|embed|link|meta|base|img|image|svg|math|video|audio|source|track|form|input|button|webview|portal)\b`),
  active(String.raw`<[a-z][\w:-]*(?:\s[^<>]*=|\/[^<>]*=)`),
  /<%[\s\S]*?(?:%>|$)/g,
  active("`\\$="),
  active(String.raw`url\(\s*(?:["']\s*)?(?:[a-z][a-z0-9+.-]*:|\/\/)`),
  active("@import"),
  active(String.raw`\b(?:javascript|vbscript):|\bdata:[a-z]+\/|\b(?:file|obsidian|shortcuts|ms-[a-z-]{1,40}|search-ms):`),
];
/** Uma imagem só passa se for claramente um ficheiro do cofre. */
const IMAGE = active(String.raw`!\[(?!\[)(?![^[\]]*\]\([ \t]*(?:<(?!<))?(?![<\/\s])[^:&\\()]{0,300}(?:\([^:&\\()]{0,100}\))?[^:&\\()]{0,100}\))`);
/** O endereço de uma imagem pode estar noutra linha: `![x][1]` e, longe dali, `[1]: https://…`. */
const DEFINITION = /^[ \t>]*\[[^\]\n]+\]:[^\n]*(?:\n[^\n]*)?/gm;
/** Um bloco de código, até à cerca que o fecha. */
const FENCE = /(?<!`)(`{3,})[ \t]*([^\n`]*)(?:\n([\s\S]*?))?(?:\n[ \t>]*\1|$(?![\s\S]))|(?<!~)(~{3,})[ \t]*([^\n]*)(?:\n([\s\S]*?))?(?:\n[ \t>]*\4|$(?![\s\S]))/g;
const RUNS = /^\{?[ \t]*(?:dataviewjs|js-engine|run-|templater|meta-bind|button)/i;
/** Estes, sem chavetas, só se leem. */
const RUNS_IN_BRACES = /^\{[ \t]*(?:jsx?|tsx?|html)\b/i;
const REMOTE = /^\s*(?:[a-z][a-z0-9+.-]*:)?[\\/]{2}/i;
const COVER = /cover|image|imagem|img|capa|banner|foto|photo|thumb|poster|miniatura/i;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const strings = (value: unknown): string[] => typeof value === "string" ? [value] : Array.isArray(value) ? value.flatMap(strings) : isRecord(value) ? Object.entries(value).flatMap(([key, one]) => [key, ...strings(one)]) : [];

/** As fórmulas de uma base podem mostrar imagens de sites. Procura também no texto já lido, porque o YAML deixa escrever letras em código. */
function activeInBase(text: string): string[] {
  let base: unknown;
  try { base = parse(text); } catch { base = undefined; }
  const views = isRecord(base) && Array.isArray(base["views"]) ? base["views"].filter(isRecord) : [];
  return [
    ...[text, ...strings(base)].flatMap((one) => /:\/\/|\b(?:html|image)\s*\(/i.test(one) ? [one] : []),
    // Um cartão mostra a imagem que está numa propriedade. Nessas, o ASTRO não põe endereços de sites.
    ...views.map(({ image }) => image).filter((image) => image !== undefined && !COVER.test(String(image))).map((image) => `imagem: ${String(image)}`),
    ...strings(base).flatMap(activeIn),
  ];
}

function activeInBlock(block: string, language: string, content: string): string[] {
  if (RUNS.test(language) || RUNS_IN_BRACES.test(language)) return [block];
  if (/^base\b/i.test(language)) return activeInBase(content.replace(/^(?:[ \t]*>[ \t]?)+/gm, ""));
  // Um nó de um diagrama pode ser uma imagem.
  return /^\{?[ \t]*mermaid/i.test(language) && /@\{/.test(content) && /img|\\/i.test(content) ? [block] : [];
}

export function activeIn(text: string): string[] {
  const images = text.match(IMAGE) ?? [];
  return [
    ...ACTIVE.flatMap((one) => text.match(one) ?? []), ...images, ...(images.length ? text.match(DEFINITION) ?? [] : []),
    ...[...text.matchAll(FENCE)].flatMap(([block, , one, inside, , other, within]) => activeInBlock(block, one ?? other ?? "", inside ?? within ?? "")),
  ];
}

const count = (all: readonly string[]) => all.reduce((sums, one) => sums.set(one, (sums.get(one) ?? 0) + 1), new Map<string, number>());

interface Canvas { readonly nodes?: unknown; readonly edges?: unknown }

function readCanvas(text: string): { nodes: Record<string, unknown>[]; edges: Record<string, unknown>[] } {
  const wrong = new Refused("Esse quadro não está no formato do Obsidian (JSON Canvas): nodes com id, type, x, y, width e height, e edges com id, fromNode e toNode.");
  let canvas: Canvas;
  try { canvas = JSON.parse(text) as Canvas; } catch { throw wrong; }
  const { nodes = [], edges = [] } = isRecord(canvas) ? canvas as Canvas : { nodes: null };
  if (!Array.isArray(nodes) || !Array.isArray(edges) || ![...nodes, ...edges].every(isRecord)) throw wrong;
  const ids = new Set(nodes.map(({ id }) => id));
  const content: Readonly<Record<string, string>> = { text: "text", file: "file", link: "url" };
  const fine = ids.size === nodes.length
    && nodes.every((node) => typeof node.id === "string" && ["x", "y", "width", "height"].every((side) => Number.isFinite(node[side]))
      && (node.type === "group" || Object.hasOwn(content, String(node.type)) && typeof node[content[String(node.type)]!] === "string"))
    && edges.every(({ id, fromNode, toNode }) => typeof id === "string" && ids.has(fromNode) && ids.has(toNode));
  if (!fine) throw wrong;
  return { nodes, edges };
}

/** O que há de ativo, conforme o tipo de ficheiro. Lança se ele não abrir no Obsidian. */
function inspect(path: string, text: string): string[] {
  if (isMarkdown(path)) {
    const front = /^---\r?\n([\s\S]*?)(?:\r?\n)?^---[ \t]*(?:\r?\n|$)/m.exec(text);
    if (/^---\r?\n/.test(text)) {
      let properties: unknown;
      try { properties = front?.index === 0 ? parse(front[1] ?? "") : undefined; } catch { properties = undefined; }
      if (properties !== null && !isRecord(properties)) throw new Refused("As propriedades no início da nota não estão bem escritas. Têm de ser linhas \"nome: valor\" entre duas linhas ---.");
    }
    let covers: unknown;
    try { covers = parse(front?.[1] ?? ""); } catch { covers = undefined; }
    return [...activeIn(text), ...Object.entries(isRecord(covers) ? covers : {}).filter(([key]) => COVER.test(key)).flatMap(([key, value]) => strings(value).filter((one) => REMOTE.test(one)).map((one) => `${key}: ${one}`))];
  }
  if (/\.canvas$/i.test(path)) {
    const { nodes, edges } = readCanvas(text);
    // Uma página dentro do quadro abre-se sozinha.
    return [...nodes.filter(({ type }) => type === "link").map(({ url }) => `página: ${String(url)}`), ...nodes.filter(({ background }) => /[:\\]|^\//.test(String(background ?? ""))).map(({ background }) => `fundo: ${String(background)}`),
      ...strings([nodes, edges]).flatMap(activeIn)];
  }
  let base: unknown;
  try { base = parse(text); } catch { base = undefined; }
  if (!isRecord(base) || Object.keys(base).some((key) => !["filters", "formulas", "properties", "summaries", "views"].includes(key)) || base["views"] !== undefined && !Array.isArray(base["views"])) {
    throw new Refused("Essa base não está no formato do Obsidian: YAML com filters, formulas, properties, summaries e views.");
  }
  return activeInBase(text);
}

/** Uma imagem que já acabou: o que vier na linha de baixo não lhe pertence. */
const whole = (image: string): boolean => image.startsWith("![") && ([["[", "]"], ["(", ")"]] as const).every(([open, close]) => image.split(open).length === image.split(close).length);

/** Confere o que o ASTRO vai escrever. O que a pessoa já lá tinha não é com ele, por isso só conta o que é novo. */
export function check(path: string, after: string, before = ""): void {
  let had: string[];
  // Se já estava estragado, também se pode arranjar.
  try { had = before === "" ? [] : inspect(path, before); } catch { had = activeIn(before); }
  const old = count(had);
  // Acrescentar uma linha a seguir a uma imagem dela não mexe na imagem.
  const below = (one: string) => [...old.keys()].some((was) => one.startsWith(`${was}\n`) && whole(was) && activeIn(one.slice(was.length)).length === 0);
  const added = [...count(inspect(path, after))].find(([one, times]) => times > (old.get(one) ?? 0) && !(times === 1 && below(one)));
  if (added) {
    throw new Refused("Não escrevo em notas nada que abra a internet ou corra um programa sozinho: imagens de sites, páginas embutidas, HTML ou código de plugins. "
      + `Use um link normal. Encontrei: ${added[0].slice(0, 80)}`);
  }
}
