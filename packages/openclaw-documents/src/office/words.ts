/** O texto de um Word, com títulos, listas e tabelas em Markdown. */
import type { OfficePart } from "../office.ts";
import type { Package } from "./package.ts";
import { walk } from "./xml.ts";

/** Uma parte lê-se de uma vez e diz-se de onde veio um dado. */
const PART = 6000;
/** Os títulos chamam-se "heading 1" em qualquer língua, e só o id muda. */
async function headings(xml: string | undefined): Promise<Map<string, number>> {
  const levels = new Map<string, number>();
  let style: string | undefined;
  if (xml) {
    walk(xml, {
      open(name, attribute) {
        if (name === "style") style = attribute("styleId");
        else if (name === "name" && style !== undefined) {
          const level = /^heading ([1-6])$/i.exec(attribute("val") ?? "")?.[1] ?? (/^title$/i.test(attribute("val") ?? "") ? "1" : undefined);
          if (level) levels.set(style, Number(level));
        }
      },
      close(name) { if (name === "style") style = undefined; },
      text() {},
    });
  }
  return levels;
}

/** O que aparece duas vezes: a caixa para os Word antigos, e o texto no sítio de onde foi movido. */
const TWICE = new Set(["Fallback", "moveFrom"]);

function blocksOf(xml: string, levels: ReadonlyMap<string, number>): string[] {
  const blocks: string[] = [];
  /** As tabelas abertas: uma célula pode ter outra tabela dentro. */
  const tables: Array<{ rows: string[][]; cell: string[] }> = [];
  // Uma caixa de texto é um parágrafo dentro de outro.
  const paragraphs: Array<{ text: string; head: number; indent: number | undefined }> = [];
  let reading = false;
  let skipped = 0;
  const add = (text: string) => { const now = paragraphs.at(-1); if (now) now.text += text; };
  walk(xml, {
    open(name, attribute) {
      if (TWICE.has(name)) skipped += 1;
      if (skipped) return;
      const now = paragraphs.at(-1);
      switch (name) {
        case "p": paragraphs.push({ text: "", head: 0, indent: undefined }); break;
        case "pStyle": if (now) now.head = levels.get(attribute("val") ?? "") ?? 0; break;
        case "numPr": if (now) now.indent = 0; break;
        case "ilvl": if (now) now.indent = Math.min(8, Number(attribute("val")) || 0); break;
        case "t": reading = true; break;
        case "tab": if (now && now.text) add("\t"); break;
        case "br": case "cr": add("\n"); break;
        case "noBreakHyphen": add("-"); break;
        case "blip": case "imagedata": add(" [imagem que não consigo ver] "); break;
        case "tbl": tables.push({ rows: [], cell: [] }); break;
        case "tr": tables.at(-1)?.rows.push([]); break;
        case "tc": { const table = tables.at(-1); if (table) table.cell = []; break; }
      }
    },
    text(text) { if (reading && !skipped) add(text); },
    close(name) {
      if (TWICE.has(name)) { skipped -= 1; return; }
      if (skipped) return;
      if (name === "t") reading = false;
      else if (name === "p") {
        const { text, head, indent } = paragraphs.pop() ?? { text: "", head: 0, indent: undefined };
        const clean = text.trim();
        if (!clean) return;
        const table = tables.at(-1);
        if (table) table.cell.push(clean);
        else blocks.push(`${head ? `${"#".repeat(head)} ` : indent === undefined ? "" : `${"  ".repeat(indent)}- `}${clean}`);
      } else if (name === "tc") {
        const table = tables.at(-1);
        table?.rows.at(-1)?.push(table.cell.join(" ").replace(/\s+/g, " ").replaceAll("|", "\\|"));
      } else if (name === "tbl") {
        const lines = (tables.pop()?.rows ?? []).filter((row) => row.some(Boolean)).map((row) => `| ${row.join(" | ")} |`);
        const outer = tables.at(-1);
        if (outer) outer.cell.push(lines.join(" "));
        // Uma tabela longa pode partir-se entre duas linhas.
        else lines.forEach((line, i) => blocks.push(i ? `\n${line}` : line));
      }
    },
  });
  return blocks;
}

const EXTRA: Readonly<Record<string, string>> = { header: "Cabeçalho", footer: "Rodapé", footnotes: "Notas de rodapé", endnotes: "Notas finais", comments: "Comentários" };

export async function readWord(file: Package): Promise<OfficePart[]> {
  const main = await file.part(file.main);
  if (main === undefined) throw new Error("sem texto");
  const links = await file.links(file.main);
  const styles = links.find(({ type }) => type === "styles");
  const levels = await headings(styles && await file.part(styles.target));
  const blocks = blocksOf(main, levels);
  const seen = new Set<string>();
  for (const { type, target } of links) {
    const label = EXTRA[type];
    const text = label && blocksOf(await file.part(target) ?? "", levels).join("\n");
    // Cada secção traz os seus, quase sempre iguais.
    if (!text || seen.has(`${type}${text}`)) continue;
    seen.add(`${type}${text}`);
    blocks.push(`[${label}]\n${text}`);
  }
  const parts: string[] = [];
  let now = "";
  for (const block of blocks) {
    const row = block.startsWith("\n");
    if (now && now.length + block.length > PART) { parts.push(now); now = ""; }
    now += now ? (row ? block : `\n\n${block}`) : block.trimStart();
  }
  if (now || !parts.length) parts.push(now);
  return parts.map((text) => ({ text }));
}
