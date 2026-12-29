import {
  AlignmentType, BorderStyle, Document, ExternalHyperlink, Footer, HeadingLevel, LevelFormat, Packer, PageNumber, PageOrientation, Paragraph, ShadingType, Table, TableCell,
  TableLayoutType, TableRow, TextRun, WidthType, type IParagraphOptions, type ParagraphChild,
} from "docx";
import { type Block, type Content, type Run, type Table as Grid } from "./blocks.ts";
import { LANDSCAPE_FROM, shares, type About } from "./look.ts";

/** Um centímetro, na medida do Word. */
const CM = 567;
const MARGIN = Math.round(2.2 * CM);
const A4 = { short: 11906, long: 16838 };
const INK = "1F2933";
const LINE = "C9CFD6";
const HEAD = "EEF1F4";
const LEVELS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];

/** O XML não aceita estes sinais, e o Word recusava o ficheiro todo. */
const clean = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");

function pieces(runs: readonly Run[]): ParagraphChild[] {
  return runs.flatMap(({ text, bold, italics, strike, code, link }): ParagraphChild[] => {
    const style = { ...(bold && { bold }), ...(italics && { italics }), ...(strike && { strike }), ...(code && { font: "Consolas" }) };
    const lines = clean(text).split("\n").map((line, i) => new TextRun({ text: line, ...(i > 0 && { break: 1 }), ...style, ...(link !== undefined && { style: "Hyperlink" }) }));
    return link === undefined ? lines : [new ExternalHyperlink({ link, children: lines })];
  });
}

export async function makeWord({ blocks, tables, shown }: Content, { title }: About): Promise<Uint8Array> {
  const wide = tables.some(({ align }) => align.length >= LANDSCAPE_FROM);
  const long = shown.length > 3000;
  const room = (wide ? A4.long : A4.short) - 2 * MARGIN;
  // Cada lista numerada tem a sua contagem: sem isto, a segunda continuava a primeira.
  const counts: Array<{ reference: string; start: number }> = [];

  const table = ({ rows, align }: Grid): Table => {
    const widths = shares(rows).map((share) => Math.round(share * room));
    const border = { style: BorderStyle.SINGLE, size: 4, color: LINE };
    return new Table({
      width: { size: room, type: WidthType.DXA }, columnWidths: widths, layout: TableLayoutType.FIXED,
      borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border },
      rows: rows.map((cells, r) => new TableRow({
        tableHeader: r === 0, cantSplit: true,
        children: cells.map((cell, c) => new TableCell({
          width: { size: widths[c]!, type: WidthType.DXA }, margins: { top: 60, bottom: 60, left: 100, right: 100 },
          ...(r === 0 && { shading: { type: ShadingType.CLEAR, color: "auto", fill: HEAD } }),
          children: [new Paragraph({ alignment: align[c] === "right" ? AlignmentType.RIGHT : align[c] === "center" ? AlignmentType.CENTER : AlignmentType.LEFT, spacing: { after: 0, line: 252 }, children: pieces(cell.runs.map((run) => (cell.bold ? { ...run, bold: true } : run))) })],
        })),
      })),
    });
  };

  const write = (parts: readonly Block[], more: IParagraphOptions = {}, level = 0): Array<Paragraph | Table> => parts.flatMap((block): Array<Paragraph | Table> => {
    switch (block.t) {
      case "heading": return [new Paragraph({ ...more, heading: LEVELS[block.depth - 1]!, children: pieces(block.runs) })];
      case "text": return [new Paragraph({ ...more, children: pieces(block.runs) })];
      case "code": return block.text.split("\n").map((line) => new Paragraph({ ...more, spacing: { after: 0 }, children: pieces([{ text: line, code: true }]) }));
      case "rule": return [new Paragraph({ ...more, border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: LINE, space: 1 } }, children: [] })];
      case "quote": return write(block.blocks, { ...more, indent: { left: CM }, border: { left: { style: BorderStyle.SINGLE, size: 12, color: LINE, space: 10 } } }, level);
      // Duas tabelas seguidas, sem nada no meio, o Word junta-as.
      case "table": return [table(block), new Paragraph({ spacing: { after: 60 }, children: [] })];
      case "list": {
        const reference = `lista-${counts.length}`;
        if (block.ordered) counts.push({ reference, start: block.start });
        return block.items.flatMap(({ checked, blocks: inside }) => {
          const [first, ...rest] = inside;
          const box: Run[] = checked === undefined ? [] : [{ text: checked ? "☒ " : "☐ " }];
          const mark: IParagraphOptions = { spacing: { after: 60 }, ...(block.ordered ? { numbering: { reference, level } } : { bullet: { level } }) };
          const lead = first?.t === "text" ? first.runs : [];
          return [new Paragraph({ ...mark, children: pieces([...box, ...lead]) }), ...write(first?.t === "text" ? rest : inside, { indent: { left: (level + 1) * 720 } }, Math.min(level + 1, 8))];
        });
      }
    }
  });

  const children = write(blocks);
  const heading = (size: number, before: number) => ({ run: { size, bold: true, color: INK, font: "Calibri" }, paragraph: { spacing: { before, after: 100 }, keepNext: true } });
  const doc = new Document({
    title: clean(title), creator: "ASTRO", features: { updateFields: false },
    styles: {
      default: {
        document: { run: { font: "Calibri", size: 22, color: INK, language: { value: "pt-PT" } }, paragraph: { spacing: { after: 140, line: 276 } } },
        heading1: heading(34, 0), heading2: heading(27, 260), heading3: heading(23, 200), heading4: heading(22, 160), heading5: heading(22, 160), heading6: heading(22, 160),
      },
    },
    numbering: {
      config: counts.map(({ reference, start }) => ({
        reference,
        levels: Array.from({ length: 9 }, (_, level) => ({ level, start, format: LevelFormat.DECIMAL, text: `%${level + 1}.`, alignment: AlignmentType.START, style: { paragraph: { indent: { left: (level + 1) * 720, hanging: 360 } } } })),
      })),
    },
    sections: [{
      // O Word recebe sempre o lado menor primeiro, e a biblioteca troca-os.
      properties: { page: { size: { width: A4.short, height: A4.long, orientation: wide ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT }, margin: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN } } },
      // O Word só conta as páginas ao abrir: uma carta curta não leva "1 / 1".
      ...(long && { footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ size: 17, color: "6B7680", children: [PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES] })] })] }) } }),
      children: children.length ? children : [new Paragraph({})],
    }],
  });
  return new Uint8Array(await Packer.toBuffer(doc));
}
