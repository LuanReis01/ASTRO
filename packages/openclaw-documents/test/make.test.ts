import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import JSZip from "jszip";
import { lastDone, undoAll } from "@astro/policy";
import { contextFor } from "../src/context.ts";
import { BadContent, readContent, totals } from "../src/make/blocks.ts";
import { excelFormat, readCell, show } from "../src/make/cells.ts";
import { makeFile, type MadeFormat } from "../src/make.ts";
import { openPdf } from "../src/pdf.ts";
import { Shelf } from "../src/shelf.ts";
import { applyChanges, createWriter } from "../src/write.ts";

const root = mkdtempSync(join(tmpdir(), "astro-feito-"));
after(() => rmSync(root, { recursive: true }));

describe("células", () => {
  test("lê valores como se escrevem em Portugal e no Brasil, e não confunde números com códigos", () => {
    const cases: Array<[string, unknown, string]> = [
      ["1.234,50 €", 1234.5, "1.234,50 €"], ["€ 50", 50, "50,00 €"], ["R$ 1.234,5", 1234.5, "R$ 1.234,50"], ["-12,00 €", -12, "-12,00 €"], ["1 250 €", 1250, "1.250,00 €"],
      ["12,5%", 0.125, "12,5%"], ["2026", 2026, "2026"], ["1.234", 1234, "1.234"], ["3.5", 3.5, "3,5"], ["1,234.50", 1234.5, "1.234,50"],
      ["31/12/2026", 46387, "31/12/2026"], ["2026-12-31", 46387, "31/12/2026"],
      ["31/02/2026", "31/02/2026", "31/02/2026"], ["0123", "0123", "0123"], ["4000-123", "4000-123", "4000-123"], ["912 345 678", "912 345 678", "912 345 678"],
      ["PT50000201231234567890154", "PT50000201231234567890154", "PT50000201231234567890154"], ["", undefined, ""],
    ];
    for (const [written, value, shown] of cases) {
      const read = readCell(written);
      assert.deepEqual([read.value, show(read.value, read.format)], [value, shown], written);
    }
    assert.equal(excelFormat(readCell("R$ 5").format), '"R$"\\ #,##0.00');
    assert.equal(excelFormat(readCell("5 €").format), '#,##0.00\\ "€"');
  });
});

/** Uma tabela com esta coluna B, e o que ficou na última célula. */
const column = (formula: string, ...cells: string[]) => {
  const { tables } = readContent(["| A | B |", "|---|---|", ...cells.map((cell, i) => `| ${"xyz"[i % 3]} | ${cell} |`), `| fim | ${formula} |`].join("\n"));
  return tables[0]!.rows.at(-1)![1]!;
};

describe("contas", () => {
  test("faz as contas e escreve-as como o Excel as quer", () => {
    const cases: Array<[formula: string, shown: string, written: string, ...cells: string[]]> = [
      ["=SUM()", "15,50 €", "SUM(B2:B4)", "10 €", "5,50 €", ""],
      ["=SOMA(B2:B3)", "3", "SUM(B2:B3)", "1", "2"],
      ["=B2-B3*2", "0,1", "B2-B3*2", "0,3", "0,1"],
      ["=(B2+B3)*2", "6", "(B2+B3)*2", "1", "2"],
      ["=10-(3-2)", "9", "10-(3-2)", "1"],
      ["=SE(B2>1,5;\"sim\";\"não\")", "sim", 'IF(B2>1.5,"sim","não")', "2"],
      ["=SUMIF(A2:A5;\"x\";B2:B5)", "5", 'SUMIF(A2:A5,"x",B2:B5)', "1", "2", "3", "4"],
      ["=COUNTIF(B2:B4,\">1\")", "2", 'COUNTIF(B2:B4,">1")', "1", "2", "3"],
      ["=IFERROR(B2/B3,0)", "0", "IFERROR(B2/B3,0)", "1", ""],
      ["=ROUND(B2*1.23,2)", "1,23", "ROUND(B2*1.23,2)", "1"],
      ["=B2*10%", "10,00 €", "B2*10%", "100 €"],
      ["=B2-B3", "30", "B2-B3", "31/12/2026", "01/12/2026"],
      ["=A2&\" e \"&B2", "x e 1", 'A2&" e "&B2', "1"],
      ["=-B2^2", "4", "-B2^2", "2"],
      ["=2.5+0.5", "3", "2.5+0.5"],
    ];
    for (const [formula, shown, written, ...cells] of cases) {
      const cell = column(formula, ...cells);
      assert.deepEqual([cell.text, cell.formula], [shown, written], formula);
    }
  });

  test("uma conta que não sabe fazer volta ao modelo, com a célula", () => {
    const cases: Array<[string, RegExp, ...string[]]> = [
      ["=HYPERLINK(\"http://x\")", /célula B2 .*HYPERLINK não existe/], ["=SUM(", /incompleta/], ["=1+", /incompleta/], ["=B2", /depende de si/], ["=B2/0", /divide por zero/, "1"],
      ["=SUM()", /linhas por cima/], ["=SUM()", /não encontrou números, só texto como "a definir"/, "a definir"], ["=B2+1", /"abc" não é um número/, "abc"], ["=Outra!B2", /não há uma folha chamada/, "1"], ["=1 2", /não esperava/],
      ["=cmd|' /c calc'!A1", /fora da tabela/], ["=B2+B9", /B9 está fora da tabela, que vai até B3/, "1"], ["=SUM(B2:B9)", /depende de si/, "1"],
    ];
    for (const [formula, message, ...cells] of cases) assert.throws(() => column(formula, ...cells), (error) => error instanceof BadContent && message.test(error.message), formula);
  });

  test("a coluna sem número é a da própria linha, e as folhas falam umas com as outras", () => {
    const content = readContent("## Resumo\n\n| O quê | Total |\n|---|---|\n| Tudo | ='Itens: maio'!C4 |\n\n## Itens maio\n\n| Preço | Qtd. | Total | % |\n|---|---|---|---|\n| 1,50 € | 2 | =A*B | =C/C4 |\n| 3 € | 1 | =A*B | =C/C4 |\n| | | **=SUM()** | |".replace("Itens: maio", "Itens maio"));
    assert.deepEqual(content.tables.map(({ name }) => name), ["Resumo", "Itens maio"]);
    assert.equal(content.tables[0]!.rows[1]![1]!.text, "6,00 €");
    assert.equal(content.tables[1]!.rows[1]![3]!.text, "50,0%");
    assert.deepEqual(totals(content.tables), { "Resumo!B2": "6,00 €", "Itens maio!C4": "6,00 €" });
    assert.match(content.shown, /\| Tudo \| 6,00 € \|[\s\S]*\| \| \| \*\*6,00 €\*\* \| \|/);
    assert.doesNotMatch(content.shown, /=/);
  });
});

describe("ficheiros", () => {
  const make = async (format: MadeFormat, source: string) => {
    const made = await makeFile({ format, title: "Teste", source });
    assert.ok(made.ok, made.ok ? "" : made.reason);
    return made;
  };
  const part = async (bytes: Uint8Array, name: string) => (await JSZip.loadAsync(bytes)).file(name)!.async("string");
  const LETTER = "Rua das Flores, 12\n4000-123 Porto\n\n# Olá, **João** & <Zé>\n\n1. um\n2. dois\n\nx\n\n1. outra vez\n\n[site](https://exemplo.pt) ![foto](https://mau.exemplo/x.png) [mau](javascript:alert)\n\n| A | B |\n|---|---|\n| x | =1+1 |\n\n- [x] feito 😀";

  test("Word: quebras de linha, listas que recomeçam e nada vindo de fora", async () => {
    const { bytes } = await make("word", LETTER);
    const document = await part(bytes, "word/document.xml");
    assert.match(document, /Rua das Flores, 12<\/w:t><\/w:r><w:r>(?:<w:rPr\/>)?<w:br\/>/);
    assert.match(document, /João[\s\S]*&amp; &lt;Zé&gt;/);
    assert.equal(new Set([...document.matchAll(/<w:numId w:val="(\d+)"/g)].map(([, id]) => id)).size, 3, "duas numeradas e uma com pontos");
    const links = await part(bytes, "word/_rels/document.xml.rels");
    assert.match(links, /https:\/\/exemplo\.pt/);
    assert.doesNotMatch(links, /mau\.exemplo|javascript/);
  });

  test("PDF: lê-se de volta, com o resultado da conta", async () => {
    const { bytes } = await make("pdf", LETTER);
    const read = await openPdf({ bytes, read: { from: 1, to: 9, asImages: false, maxLetters: 9000, maxImages: 0 } });
    assert.ok(read.ok);
    const text = read.parts.map((one) => (one.type === "text" ? one.text : "")).join("\n");
    assert.match(text, /Rua das Flores, 12\s*\n\s*4000-123 Porto/);
    assert.match(text, /Olá, João & <Zé>[\s\S]*x\s+2/);
  });

  test("Excel: números, datas e contas a sério, e um texto nunca é uma conta", async () => {
    const { bytes, totals: results } = await make("excel", "# Contas: [maio]\n\n| Dia | Valor |\n|---|---|\n| 31/12/2026 | 12,50 € |\n| x | 7,5 € |\n| `+1` | =SUM(B2:B3) |\n\nNota & fim");
    assert.deepEqual(results, { B4: "20,00 €" });
    const sheet = await part(bytes, "xl/worksheets/sheet1.xml");
    assert.match(sheet, /<c r="A2" s="\d+"><v>46387<\/v>/);
    assert.match(sheet, /<c r="B4" s="\d+"><f>SUM\(B2:B3\)<\/f><v>20<\/v>/);
    assert.match(sheet, /<c r="A6" t="inlineStr"><is><t xml:space="preserve">Nota &#38; fim/);
    assert.match(await part(bytes, "xl/workbook.xml"), /sheet name="Contas maio"/);
    assert.match(sheet, /<c r="A4"[^>]*t="inlineStr"[^]*?\+1/);
    assert.deepEqual(await makeFile({ format: "excel", title: "x", source: "Só texto" }), { ok: false, reason: "Uma planilha precisa de pelo menos uma tabela em Markdown." });
  });

  test("uma tabela grande cabe e não demora", async () => {
    const rows = Array.from({ length: 400 }, (_, i) => `| ${i} | Compra ${i} | ${i},50 € |`);
    for (const format of ["word", "excel", "pdf"] as const) assert.ok((await make(format, `| N | O quê | Valor |\n|---|---|---|\n${rows.join("\n")}\n| | Total | =SUM() |`)).totals["C402"] === "80.000,00 €");
  });
});

describe("fazer e mudar", () => {
  const dir = join(root, "estante");
  let now = Date.now();
  const shelf = new Shelf(dir, () => now);
  const call = async (params: object, { sessionKey = "a", runId = "r1" } = {}) =>
    (await createWriter(shelf, { sessionKey, runId, assertCurrent: () => {} }).execute("t", params)).details as { document: string; name: string; version?: number; results?: object };
  const SOURCE = "| O quê | Valor |\n|---|---|\n| Renda | 750 € |\n| Luz | 60 € |\n| Total | =SUM() |";

  test("uma mudança pequena faz outra versão, encontrada pelo nome noutra conversa, e desfaz-se", async () => {
    const first = await call({ format: "excel", name: "Despesas de dezembro", content: SOURCE });
    assert.deepEqual([first.name, first.results], ["Despesas de dezembro.xlsx", { B4: "810,00 €" }]);
    const second = await call({ document: "despesas", changes: [{ find: "60 €", replace: "65 €" }] }, { sessionKey: "b", runId: "r2" });
    assert.deepEqual([second.name, second.version, second.results], ["Despesas de dezembro.xlsx", 2, { B4: "815,00 €" }]);
    assert.equal(shelf.findMade(first.document)?.id, second.document, "o id antigo leva à última versão");
    const again = new Shelf(dir, () => now);
    assert.equal(again.findMade("DESPESAS")?.id, second.document, "depois de reiniciar também");
    await undoAll(lastDone());
    assert.equal(shelf.findMade("despesas")?.id, first.document);
    const pdf = await call({ document: first.document, format: "pdf" });
    assert.deepEqual([pdf.name, pdf.version], ["Despesas de dezembro.pdf", undefined]);
    assert.equal(shelf.made().length, 2, "noutro formato ficam os dois");
  });

  test("diz ao modelo o que corrigir, e não guarda nada", async () => {
    const before = readdirSync(dir).length;
    await assert.rejects(call({ document: "carta", content: "x" }), /Não fiz nenhum documento assim\. Os mais recentes: Despesas/);
    await assert.rejects(call({ content: "x" }), /Falta dizer format e name/);
    await assert.rejects(call({ format: "word", name: "x" }), /Falta content/);
    await assert.rejects(call({ format: "excel", name: "x", content: "| A |\n|---|\n| =XPTO(1) |" }), /célula A2/);
    await assert.rejects(call({ format: "word", name: "x", content: "a".repeat(30_001) }), /máximo é 30000/);
    assert.throws(() => applyChanges("a b a", [{ find: "a", replace: "c" }]), /aparece 2 vezes/);
    assert.throws(() => applyChanges("a", [{ find: "z", replace: "c" }]), /Não encontrei "z"/);
    assert.equal(readdirSync(dir).length, before);
  });

  test("o modelo sabe dos recentes, e só da última versão", async () => {
    const one = await call({ format: "word", name: "Carta", content: "Olá" }, { sessionKey: "c" });
    const two = await call({ document: one.document, content: "Olá, Zé" }, { sessionKey: "c" });
    const context = contextFor(shelf.of("c"), "r9", now)!;
    assert.match(context, new RegExp(`você fez nesta conversa.*${two.document}`));
    assert.doesNotMatch(context, new RegExp(one.document));
    assert.equal(contextFor(shelf.of("c"), "r9", now + 13 * 3_600_000), undefined);
    assert.ok(!shelf.attach([two.document], "c", "envio"), "não se pode enviar como se fosse da pessoa");
    shelf.discard(two.document);
    now += 300 * 86_400_000;
    shelf.tidy();
    assert.ok(shelf.get(two.document), "fica um ano");
    now += 100 * 86_400_000;
    shelf.tidy();
    assert.equal(shelf.get(two.document), undefined);
  });
});
