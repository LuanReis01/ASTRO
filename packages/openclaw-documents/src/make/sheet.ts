/** Escreve um ficheiro do Excel: só o que uma folha do ASTRO usa, sem uma biblioteca que já ninguém mantém. */
import JSZip from "jszip";
import { BadContent, textOf, type Block, type Cell, type Content, type Table } from "./blocks.ts";
import { excelFormat } from "./cells.ts";
import { letters } from "./formula.ts";
import { LANDSCAPE_FROM, type About } from "./look.ts";

const xml = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`);
const HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
/** O limite de texto de uma célula do Excel. */
const MAX_TEXT = 32_000;

/** Junta os estilos iguais: o Excel guarda uma lista e cada célula diz o número do seu. */
class Styles {
  readonly #formats: string[] = [];
  readonly #all = new Map<string, number>([["", 0]]);
  readonly #list: string[] = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];

  of(format: string | undefined, look: { bold: boolean; head: boolean; align: string }): number {
    const key = JSON.stringify([format, look]);
    const known = this.#all.get(key);
    if (known !== undefined) return known;
    let id = 0;
    if (format !== undefined) {
      if (!this.#formats.includes(format)) this.#formats.push(format);
      // Até 163 são os que já vêm com o Excel.
      id = 164 + this.#formats.indexOf(format);
    }
    this.#list.push(`<xf numFmtId="${id}" fontId="${look.bold ? 1 : 0}" fillId="${look.head ? 2 : 0}" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">`
      + `<alignment horizontal="${look.align}" vertical="${look.head ? "center" : "top"}" wrapText="1"/></xf>`);
    this.#all.set(key, this.#list.length - 1);
    return this.#list.length - 1;
  }

  xml(): string {
    const side = (name: string) => `<${name} style="thin"><color rgb="FFC9CFD6"/></${name}>`;
    return `${HEADER}<styleSheet ${MAIN}>`
      + (this.#formats.length ? `<numFmts count="${this.#formats.length}">${this.#formats.map((format, i) => `<numFmt numFmtId="${164 + i}" formatCode="${xml(format)}"/>`).join("")}</numFmts>` : "")
      + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>'
      + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEF1F4"/><bgColor indexed="64"/></patternFill></fill></fills>'
      + `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${["left", "right", "top", "bottom"].map(side).join("")}<diagonal/></border></borders>`
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + `<cellXfs count="${this.#list.length}">${this.#list.join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }
}

function writeCell({ value, format, formula, bold }: Cell, at: string, head: boolean, align: string, styles: Styles): string {
  const style = styles.of(head || typeof value !== "number" ? undefined : excelFormat(format), { bold, head, align });
  const f = formula === undefined ? "" : `<f>${xml(formula)}</f>`;
  if (typeof value === "number") return `<c r="${at}" s="${style}">${f}<v>${value}</v></c>`;
  if (typeof value === "boolean") return `<c r="${at}" s="${style}" t="b">${f}<v>${Number(value)}</v></c>`;
  if (value === undefined) return `<c r="${at}" s="${style}"${f && ' t="str"'}>${f}${f && "<v></v>"}</c>`;
  if (value.length > MAX_TEXT) throw new BadContent("Uma célula tem texto a mais para o Excel.");
  // Guardado como texto, nunca como conta: "=..." vindo de um e-mail não corre.
  return formula !== undefined ? `<c r="${at}" s="${style}" t="str">${f}<v>${xml(value)}</v></c>` : `<c r="${at}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
}

function writeSheet({ rows, align }: Table, notes: readonly string[], first: boolean, styles: Styles): string {
  const width = rows[0]!.length;
  const end = `${letters(width)}${rows.length}`;
  const cols = rows[0]!.map((_, c) => {
    const longest = Math.max(...rows.map((row) => row[c]!.text.split("\n").reduce((most, line) => Math.max(most, line.length), 0)));
    return `<col min="${c + 1}" max="${c + 1}" width="${Math.min(60, Math.max(10, longest * 1.1 + 3)).toFixed(1)}" customWidth="1"/>`;
  });
  const body = rows.map((cells, r) => `<row r="${r + 1}">${cells.map((cell, c) => writeCell(cell, `${letters(c + 1)}${r + 1}`, r === 0, align[c]!, styles)).join("")}</row>`);
  // Por baixo da tabela, para não mudar os números das linhas de que as contas falam.
  const extra = notes.map((note, i) => `<row r="${rows.length + 2 + i}"><c r="A${rows.length + 2 + i}" t="inlineStr"><is><t xml:space="preserve">${xml(note)}</t></is></c></row>`);
  return `${HEADER}<worksheet ${MAIN}><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${end}"/>`
    + `<sheetViews><sheetView${first ? ' tabSelected="1"' : ""} workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>`
    + `<sheetFormatPr defaultRowHeight="15"/><cols>${cols.join("")}</cols><sheetData>${body.join("")}${extra.join("")}</sheetData>`
    + `<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${width >= LANDSCAPE_FROM ? "landscape" : "portrait"}" fitToWidth="1" fitToHeight="0"/></worksheet>`;
}

/** O texto solto, para ficar por baixo da tabela a que se segue. */
function plainText(block: Block): string[] {
  switch (block.t) {
    case "heading": case "text": return textOf(block.runs).split("\n");
    case "code": return block.text.split("\n");
    case "quote": return block.blocks.flatMap(plainText);
    case "list": return block.items.flatMap(({ blocks }, i) => blocks.flatMap(plainText).map((line, n) => (n > 0 ? `  ${line}` : `${block.ordered ? `${block.start + i}.` : "•"} ${line}`)));
    default: return [];
  }
}

export async function makeSheet({ blocks, tables }: Content, { title }: About): Promise<Uint8Array> {
  if (tables.length === 0) throw new BadContent("Uma planilha precisa de pelo menos uma tabela em Markdown.");
  const notes = new Map(tables.map((table) => [table, [] as string[]]));
  let last = tables[0]!;
  for (const block of blocks) {
    if (block.t === "table") last = block;
    // Os títulos já dão nome às folhas.
    else if (block.t !== "heading") notes.get(last)!.push(...plainText(block));
  }
  const styles = new Styles();
  const sheets = tables.map((table, i) => writeSheet(table, notes.get(table)!, i === 0, styles));
  const zip = new JSZip();
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  zip.file("[Content_Types].xml", `${HEADER}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
    + `<Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}.worksheet+xml"/>`).join("")}`
    + `<Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`);
  zip.file("_rels/.rels", `${HEADER}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/>`
    + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>');
  zip.file("docProps/core.xml", `${HEADER}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xml(title)}</dc:title><dc:creator>ASTRO</dc:creator></cp:coreProperties>`);
  zip.file("xl/workbook.xml", `${HEADER}<workbook ${MAIN} xmlns:r="${REL}"><bookViews><workbookView/></bookViews><sheets>${tables.map(({ name }, i) => `<sheet name="${xml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>`
    // Ao abrir, o Excel refaz as contas todas.
    + '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>');
  zip.file("xl/_rels/workbook.xml.rels", `${HEADER}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}`
    + `<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`);
  zip.file("xl/styles.xml", styles.xml());
  sheets.forEach((sheet, i) => zip.file(`xl/worksheets/sheet${i + 1}.xml`, sheet));
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE", mimeType: `${type}.sheet` });
}
