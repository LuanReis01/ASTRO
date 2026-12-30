import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import JSZip from "jszip";
import { makeFile } from "../src/make.ts";
import { display, lookOf } from "../src/office/sheets.ts";
import { walk } from "../src/office/xml.ts";
import { openOffice } from "../src/office.ts";
import { readPages } from "../src/read.ts";
import { RefusedFile, Shelf } from "../src/shelf.ts";

const root = mkdtempSync(join(tmpdir(), "astro-office-"));
after(() => rmSync(root, { recursive: true }));

const MAIN = "application/vnd.openxmlformats-officedocument";
/** Um ficheiro do Office com estas peças. As ligações saem dos nomes. */
async function pack(main: string, type: string, parts: Record<string, string>, links: Record<string, string> = {}): Promise<Buffer> {
  const zip = new JSZip();
  const rels = (all: Array<[string, string]>) => `<Relationships>${all.map(([kind, target], i) => `<Relationship Id="rId${i + 1}" Type="http://x/relationships/${kind}" Target="${target}"/>`).join("")}</Relationships>`;
  zip.file("[Content_Types].xml", `<?xml version="1.0"?><Types><Override PartName="/${main}" ContentType="${type}"/></Types>`);
  zip.file("_rels/.rels", rels([["officeDocument", main]]));
  const [dir, name] = main.split("/") as [string, string];
  zip.file(`${dir}/_rels/${name}.rels`, rels(Object.entries(links).map(([target, kind]) => [kind, target])));
  for (const [path, xml] of Object.entries(parts)) zip.file(path, xml);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
const word = (body: string, more: Record<string, string> = {}, links: Record<string, string> = {}) =>
  pack("word/document2.xml", `${MAIN}.wordprocessingml.document.main+xml`, { "word/document2.xml": `<w:document><w:body>${body}</w:body></w:document>`, ...more }, links);
const excel = (sheets: string, parts: Record<string, string>, links: Record<string, string>) =>
  pack("xl/workbook.xml", `${MAIN}.spreadsheetml.sheet.main+xml`, { "xl/workbook.xml": `<workbook><sheets>${sheets}</sheets></workbook>`, ...parts }, links);
async function text(bytes: Buffer): Promise<string> {
  const opened = await openOffice(bytes);
  assert.ok(opened.ok, JSON.stringify(opened));
  return opened.parts.map((part) => (part.title ? `${part.title}\n` : "") + part.text).join("\n---\n");
}

test("o XML lê-se com aspas, comentários e entidades, sem abrir as que o ficheiro inventa", () => {
  const seen: string[] = [];
  walk(`<?xml version="1.0"?><!DOCTYPE a><!-- <x> --><a:b k="1 > 0" w:j='A&#38;B'>caf&#xe9; &lt;&amp;&eu;<![CDATA[<c>]]></a:b><d/>`, {
    open: (name, attribute) => seen.push(`+${name}:${attribute("k")}:${attribute("j")}`), close: (name) => seen.push(`-${name}`), text: (value) => seen.push(value),
  });
  assert.deepEqual(seen, ["+b:1 > 0:A&B", "café <&&eu;", "<c>", "-b", "+d:undefined:undefined", "-d"]);
  assert.throws(() => walk("<a", { open() {}, close() {}, text() {} }));
});

test("os números mostram-se como no Excel", () => {
  const cases: Array<[value: number, id: number, code: string | undefined, shown: string]> = [
    [1234.5, 0, undefined, "1234,5"], [0.1 + 0.2, 0, undefined, "0,3"], [1234.5, 4, undefined, "1.234,50"], [0.125, 10, undefined, "12,50%"],
    [46387, 14, undefined, "31/12/2026"], [46387.75, 22, undefined, "31/12/2026 18:00"], [0.5, 20, undefined, "12:00"], [1.5, 46, undefined, "36:00"],
    [1234.5, 164, '#,##0.00\\ "€"', "1.234,50 €"], [1234.5, 164, '_-[$€-816]* #,##0.00_-;-[$€-816]* #,##0.00_-', "1.234,50 €"], [5, 164, '"R$"\\ #,##0.00', "R$ 5,00"], [5, 164, "[$-409]0.0", "5,0"],
    [46387, 164, "[$-816]d\\ mmmm\\ yyyy", "31/12/2026"], [46387, 164, "mmm/yy", "31/12/2026"], [0.75, 164, "hh:mm", "18:00"], [1.25, 164, "[h]:mm", "30:00"], [46387.5, 164, "dd/mm/yyyy hh:mm", "31/12/2026 12:00"],
    [1500000, 164, "0.0,,", "1500000"], [0.25, 164, "# ?/?", "0,25"], [7, 164, '"Nº "0', "7"], [-3.5, 164, "[Red]0.00", "-3,50"], [3, 164, "@", "3"],
  ];
  for (const [value, id, code, shown] of cases) assert.equal(display(value, lookOf(id, code)), shown, code ?? String(id));
  assert.equal(display(0, { kind: "date", decimals: 0 }, true), "01/01/1904");
});

describe("Word", () => {
  const p = (inside: string) => `<w:p>${inside}</w:p>`;
  const t = (value: string) => `<w:r><w:t xml:space="preserve">${value}</w:t></w:r>`;

  test("títulos, listas, tabelas, notas e cabeçalhos, sem o que foi apagado nem o que vem repetido", async () => {
    const cell = (value: string) => `<w:tc>${p(t(value))}</w:tc>`;
    const bytes = await word([
      p(`<w:pPr><w:pStyle w:val="Ttulo1"/><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr>${t("Contrato ")}${t("de &amp; arrendamento")}`),
      p(`${t("A renda é de ")}<w:del><w:r><w:delText>700</w:delText></w:r></w:del><w:ins>${t("750")}</w:ins>${t(" €")}<w:r><w:br/><w:t>por mês</w:t></w:r>`),
      p(`<w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="2"/></w:numPr></w:pPr>${t("água")}`),
      `<w:tbl><w:tr>${cell("Mês")}${cell("Valor")}</w:tr><w:tr>${cell("Janeiro")}${cell("750 | €")}</w:tr></w:tbl>`,
      p(`<w:r><mc:AlternateContent><mc:Choice><w:txbxContent>${p(t("caixa"))}</w:txbxContent></mc:Choice><mc:Fallback><w:txbxContent>${p(t("caixa"))}</w:txbxContent></mc:Fallback></mc:AlternateContent></w:r>${t("depois")}`),
      p(`<w:moveFrom>${t("movido")}</w:moveFrom><w:r><w:drawing><a:blip r:embed="x"/></w:drawing></w:r>`),
      p(`<w:r><w:instrText>PAGE</w:instrText></w:r>`),
    ].join(""), {
      "word/styles.xml": '<w:styles><w:style w:styleId="Ttulo1"><w:name w:val="heading 1"/></w:style></w:styles>',
      "word/header1.xml": `<w:hdr>${p(t("Imobiliária Sul"))}</w:hdr>`, "word/header2.xml": `<w:hdr>${p(t("Imobiliária Sul"))}</w:hdr>`,
      "word/footnotes.xml": `<w:footnotes>${p(t("Sem IVA."))}</w:footnotes>`,
    }, { "styles.xml": "styles", "header1.xml": "header", "header2.xml": "header", "footnotes.xml": "footnotes", "nada.xml": "comments" });
    assert.equal(await text(bytes), [
      "# Contrato de & arrendamento", "A renda é de 750 €\npor mês", "  - água", "| Mês | Valor |\n| Janeiro | 750 \\| € |", "caixa", "depois",
      "[imagem que não consigo ver]", "[Cabeçalho]\nImobiliária Sul", "[Notas de rodapé]\nSem IVA.",
    ].join("\n\n"));
  });

  test("um longo parte-se sem cortar parágrafos, e lê-se de onde ficou", async () => {
    const shelf = new Shelf(join(root, "longo"));
    const doc = await shelf.add("longo.docx", await word(Array.from({ length: 60 }, (_, i) => p(t(`P${i + 1} ${"x".repeat(990)}`))).join("")));
    assert.deepEqual([doc.kind, doc.pages, doc.mimeType], ["word", 10, `${MAIN}.wordprocessingml.document`]);
    shelf.attach([doc.id], "a", "1");
    const first = (await readPages(shelf, "a", doc.id, {}))!;
    assert.deepEqual([first.unit, first.from, first.to, first.pages], ["parte", 1, 5, 10]);
    const rest = (await readPages(shelf, "a", doc.id, { from: 6 }))!;
    assert.deepEqual([rest.from, rest.to], [6, 10]);
    const all = [...first.parts, ...rest.parts].map((part) => (part.type === "text" ? part.text : "")).join("\n");
    assert.deepEqual([...all.matchAll(/P(\d+) /g)].map(([, n]) => Number(n)), Array.from({ length: 60 }, (_, i) => i + 1));
    assert.equal(await readPages(shelf, "outra", doc.id, {}), undefined);
  });
});

describe("Excel", () => {
  test("folhas, linhas, valores e contas, só com as colunas usadas", async () => {
    const bytes = await excel('<sheet name="Casa" sheetId="1" r:id="rId1"/><sheet name="Notas" state="hidden" sheetId="2" r:id="rId2"/><sheet name="G" sheetId="3" r:id="rId3"/><sheet name="V" sheetId="4" r:id="rId4"/>', {
      "xl/worksheets/a.xml": `<worksheet><sheetData>
        <row r="2"><c r="B2" t="s"><v>0</v></c><c r="D2" t="s"><v>1</v></c></row>
        <row r="3"><c r="B3" t="inlineStr"><is><t>Lu</t><rPh><t>x</t></rPh><r><t>z</t></r></is></c><c r="D3" s="1"><v>48.5</v></c></row>
        <row r="9"><c r="B9" t="str"><f>A1&amp;"x"</f><v>x</v></c><c r="D9" s="1"><f>SUM(D3:D8)</f><v>48.5</v></c><c r="E9" t="e"><v>#REF!</v></c></row></sheetData></worksheet>`,
      "xl/worksheets/b.xml": '<worksheet><sheetData><row><c t="b"><v>1</v></c><c><f>1+1</f></c></row></sheetData></worksheet>',
      "xl/worksheets/d.xml": "<worksheet><sheetData/></worksheet>",
      "xl/sharedStrings.xml": "<sst><si><t>O que</t></si><si><r><t>Val</t></r><r><t>or\n €</t></r></si></sst>",
      "xl/styles.xml": '<styleSheet><numFmts><numFmt numFmtId="170" formatCode="#,##0.00\\ &quot;€&quot;"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="170"/></cellXfs></styleSheet>',
    }, { "worksheets/a.xml": "worksheet", "worksheets/b.xml": "worksheet", "chartsheets/c.xml": "chartsheet", "/xl/worksheets/d.xml": "worksheet", "sharedStrings.xml": "sharedStrings", "styles.xml": "styles" });
    assert.equal(await text(bytes), [
      'Folha "Casa"\n| Linha | B | D | E |\n| 2 | O que | Valor € |  |\n| 3 | Luz | 48,50 € |  |\n| 9 | x (=A1&"x") | 48,50 € (=SUM(D3:D8)) | #REF! |',
      'Folha "Notas" (escondida)\n(Um ? é uma conta que o arquivo traz sem o resultado.)\n| Linha | A | B |\n| 1 | Sim | ? (=1+1) |',
      'Folha "G"\n(só um gráfico, que não consigo ver)', 'Folha "V"\n(vazia)',
    ].join("\n---\n"));
  });

  test("lê o que o ASTRO faz, e uma folha grande vem por partes, sempre com as colunas", async () => {
    const made = await makeFile({ format: "excel", title: "x", source: `## Muitas\n\n| Dia | Valor |\n|---|---|\n${Array.from({ length: 800 }, (_, i) => `| 01/12/2026 | ${i} € |`).join("\n")}` });
    assert.ok(made.ok);
    const opened = await openOffice(made.bytes);
    assert.ok(opened.ok && opened.parts.length > 3);
    assert.ok(opened.parts.every((part) => part.title === 'Folha "Muitas"' && part.text.startsWith("| Linha | A | B |\n") && part.text.length < 6200));
    assert.match(opened.parts.at(-1)!.text, /\| 801 \| 01\/12\/2026 \| 799,00 € \|$/);
  });
});

test("o que não se consegue ler é recusado, com o motivo", async () => {
  const shelf = new Shelf(join(root, "recusas"));
  const refused = (bytes: Buffer, reason: string) => assert.rejects(shelf.add("x.docx", bytes), (error) => error instanceof RefusedFile && error.reason === reason, reason);
  const old = Buffer.from("d0cf11e0a1b11ae1", "hex");
  await refused(old, "old");
  await refused(Buffer.concat([old, Buffer.alloc(600), Buffer.from("EncryptedPackage", "utf16le")]), "password");
  await refused(await new JSZip().file("a.txt", "x").generateAsync({ type: "nodebuffer" }), "type");
  await refused(await pack("ppt/presentation.xml", `${MAIN}.presentationml.presentation.main+xml`, { "ppt/presentation.xml": "<p/>" }), "type");
  await refused(Buffer.concat([Buffer.from("PK\x03\x04"), Buffer.alloc(100)]), "damaged");
  await refused(await word("<w:p><w:t"), "damaged");
  // 200 MB de espaços cabem em 200 KB.
  await refused(await word(" ".repeat(200 * 1024 * 1024)), "size");
});

test("pode ser interrompida", async () => {
  await assert.rejects(openOffice(await word(""), AbortSignal.abort()));
});
