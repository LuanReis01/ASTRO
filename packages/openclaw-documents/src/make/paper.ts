import { dirname, join } from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pdfmake from "pdfmake";
import type { Content as Piece, TDocumentDefinitions, TableCell } from "pdfmake/interfaces.js";
import type { Block, Content, Run, Table } from "./blocks.ts";
import { LANDSCAPE_FROM, shares, type About } from "./look.ts";

const INK = "#1f2933";
const LINE = "#c9cfd6";
const HEAD = "#eef1f4";
const SIZES = [17, 13.5, 11.5, 11, 11, 11];
/** A4 menos as margens, em pontos. */
const MARGIN = 62;
const ROOM = { portrait: 595.28 - 2 * MARGIN, landscape: 841.89 - 2 * MARGIN };

const BUILT = join(import.meta.dirname, "letra");
const FONTS = existsSync(BUILT) ? BUILT : join(dirname(fileURLToPath(import.meta.resolve("pdfmake"))), "../fonts/Roboto");
const font = (name: string) => join(FONTS, `Roboto-${name}.ttf`);

/** A letra não tem estes desenhos, e saía um quadrado vazio. */
const drawable = (text: string) => text
  .replace(/[→➜➔⇒]/g, "->").replace(/[←⇐]/g, "<-").replace(/[✓✔✅☑]/g, "[x]").replace(/[✗✘❌☒]/g, "[ ]").replace(/☐/g, "[ ]").replace(/[●▪■◦]/g, "•")
  .replace(/[\p{Extended_Pictographic}\u{fe0f}\u{200d}\u{1f3fb}-\u{1f3ff}]/gu, (sign) => (/[©®™]/.test(sign) ? sign : ""))
  .replace(/[\u0000-\u0008\u000b-\u001f]/g, "");

const pieces = (runs: readonly Run[], bold = false) => (runs.length ? runs : [{ text: "" }]).map((run) => ({
  text: drawable(run.text), ...((bold || run.bold) && { bold: true }), ...(run.italics && { italics: true }),
  ...(run.strike && { decoration: "lineThrough" as const }), ...(run.code && { background: HEAD }),
  ...(run.link !== undefined && { link: run.link, color: "#1d5fa8", decoration: "underline" as const }),
}));

export async function makePaper({ blocks, tables }: Content, { title }: About): Promise<Uint8Array> {
  const wide = tables.some(({ align }) => align.length >= LANDSCAPE_FROM);
  const room = wide ? ROOM.landscape : ROOM.portrait;

  const table = ({ rows, align }: Table): Piece => ({
    margin: [0, 4, 0, 12], fontSize: 9.5,
    table: {
      headerRows: 1, dontBreakRows: true, keepWithHeaderRows: 1,
      // A largura de cada célula inclui as margens e a linha.
      widths: shares(rows).map((share) => share * room - 13),
      body: rows.map((cells, r) => cells.map((cell, c): TableCell => ({ text: pieces(cell.runs, cell.bold), alignment: align[c]!, ...(r === 0 && { fillColor: HEAD }) }))),
    },
    layout: { hLineColor: () => LINE, vLineColor: () => LINE, hLineWidth: () => 0.6, vLineWidth: () => 0.6, paddingLeft: () => 6, paddingRight: () => 6, paddingTop: () => 4, paddingBottom: () => 4 },
  });

  const write = (parts: readonly Block[], width = room): Piece[] => parts.map((block): Piece => {
    switch (block.t) {
      case "heading": return { text: pieces(block.runs, true), fontSize: SIZES[block.depth - 1]!, margin: [0, block.depth === 1 ? 0 : 10, 0, 6], headlineLevel: block.depth };
      case "text": return { text: pieces(block.runs), margin: [0, 0, 0, 8] };
      case "code": return { text: drawable(block.text), preserveLeadingSpaces: true, background: HEAD, fontSize: 9, margin: [0, 0, 0, 8] };
      case "rule": return { canvas: [{ type: "line", x1: 0, y1: 0, x2: width, y2: 0, lineWidth: 0.7, lineColor: LINE }], margin: [0, 6, 0, 12] };
      case "quote": return { stack: write(block.blocks, width - 18), margin: [18, 0, 0, 0], color: "#52606d" };
      case "table": return table(block);
      case "list": {
        const items = block.items.map(({ checked, blocks: inside }): Piece => {
          const box: Block[] = checked === undefined ? [] : [{ t: "text", runs: [{ text: checked ? "[x] " : "[ ] " }, ...(inside[0]?.t === "text" ? inside[0].runs : [])] }];
          return { stack: write(checked !== undefined && inside[0]?.t === "text" ? [...box, ...inside.slice(1)] : [...box, ...inside], width - 18).map((piece) => (typeof piece === "object" && "text" in piece ? { ...piece, margin: [0, 0, 0, 3] } : piece)) };
        });
        return block.ordered ? { ol: items, start: block.start, margin: [0, 0, 0, 8] } : { ul: items, margin: [0, 0, 0, 8] };
      }
    }
  });

  const definition: TDocumentDefinitions = {
    info: { title: drawable(title), creator: "ASTRO", producer: "ASTRO" }, language: "pt-PT",
    pageSize: "A4", pageOrientation: wide ? "landscape" : "portrait", pageMargins: [MARGIN, MARGIN, MARGIN, MARGIN],
    defaultStyle: { font: "Roboto", fontSize: 10.5, lineHeight: 1.2, color: INK },
    footer: (page, pages) => (pages > 1 ? { text: `${page} / ${pages}`, alignment: "right", fontSize: 8.5, color: "#6b7680", margin: [MARGIN, 24, MARGIN, 0] } : null),
    // Um título não fica sozinho no fim da página.
    pageBreakBefore: (node, { getFollowingNodesOnPage }) => node.headlineLevel !== undefined && getFollowingNodesOnPage().length === 0,
    content: blocks.length ? write(blocks) : [""],
  };
  // Não se vai buscar nada à Internet nem ao disco, além das letras.
  pdfmake.setUrlAccessPolicy(() => false);
  pdfmake.setLocalAccessPolicy((path: string) => path.startsWith(FONTS));
  pdfmake.setFonts({ Roboto: { normal: font("Regular"), bold: font("Medium"), italics: font("Italic"), bolditalics: font("MediumItalic") } });
  return new Uint8Array(await pdfmake.createPdf(definition).getBuffer());
}
