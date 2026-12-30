import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { offerDocuments, type Documents, type Kept } from "@astro/openclaw-documents/bridge";
import { fetchDocument, PIECE, savable, saveDocument } from "../src/files.ts";

const WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const letter: Kept = { id: "aaaaaaaaaaaa", name: "Carta.docx", mimeType: WORD, size: 3, made: {} };
const scan: Kept = { id: "bbbbbbbbbbbb", name: "fatura", mimeType: "application/pdf", size: 3 };
const find = (wanted: string, exact: boolean) => [letter, scan].find(({ id, name }) => id === wanted || (!exact && name.toLowerCase().includes(wanted.toLowerCase())));
const save = (document: string, path: string) => savable({ action: "save", document, path }, find);

test("o que se autoriza guardar é o documento verdadeiro, com o caminho completo", () => {
  const ready = save("carta", "Documentos/Casa/senhorio.docx")?.params;
  assert.deepEqual(ready, { action: "save", document: "Carta.docx [aaaaaaaaaaaa]", path: "Documentos/Casa/senhorio.docx" });
  assert.equal(savable(ready!, find), undefined, "o que já está certo não muda");
  assert.equal(save("Outra.docx [aaaaaaaaaaaa]", "Documentos/a.docx")?.params?.["document"], "Carta.docx [aaaaaaaaaaaa]");
  assert.equal(save("carta", "Documentos\\")?.params?.["path"], "Documentos/Carta.docx");
  assert.equal(save("fatura", "Documentos")?.params?.["path"], "Documentos/fatura.pdf");
});

test("recusa antes de perguntar o que não existe ou ficaria com a extensão errada", () => {
  assert.match(save("contrato", "Documentos/a.docx")?.wrong ?? "", /Não encontro/);
  for (const path of ["Documentos/carta.exe", "Documentos/carta.pdf", "Documentos/Casa"]) assert.match(save("carta", path)?.wrong ?? "", /\.docx/, path);
  assert.equal(savable({ action: "write", path: "Documentos/a.txt", content: "x" }, find), undefined);
});

/** O disco de um PC, com pedaços de tamanho igual aos do agente. */
function disk(file: Buffer) {
  const orders: Array<Record<string, any>> = [];
  return {
    orders, modified: "1",
    async call(action: string, params: Readonly<Record<string, unknown>>) {
      orders.push({ action, ...params });
      const { offset } = params as { offset: number };
      return action === "save" ? { created: params["path"] } : { path: "Documentos/luz.pdf", size: file.length, modified: this.modified, data: file.subarray(offset, offset + PIECE).toString("base64") };
    },
  };
}

test("um documento vem e vai inteiro, aos pedaços", async () => {
  const file = Buffer.alloc(PIECE * 2 + 5, "abc");
  const pc = disk(file);
  const got = await fetchDocument(pc, "documents/luz.pdf");
  assert.ok(got.bytes.equals(file));
  assert.deepEqual([got.name, got.from, pc.orders.map(({ offset }) => offset)], ["luz.pdf", `pc:Documentos/luz.pdf:1:${file.length}`, [0, PIECE, PIECE * 2]]);

  offerDocuments({ bytes: async () => file } as unknown as Documents);
  pc.orders.length = 0;
  assert.deepEqual(await saveDocument(pc, find, "Carta.docx [aaaaaaaaaaaa]", "Documentos/a.docx"), { created: "Documentos/a.docx" });
  assert.ok(Buffer.concat(pc.orders.map(({ data }) => Buffer.from(data, "base64"))).equals(file));
  assert.equal(new Set(pc.orders.map(({ id }) => id)).size, 1);
  assert.deepEqual([pc.orders[0]!["total"], pc.orders[0]!["sha256"], pc.orders[0]!["outside"]], [file.length, createHash("sha256").update(file).digest("hex"), false]);
  await saveDocument(pc, find, "fatura [bbbbbbbbbbbb]", "Documentos/a.pdf");
  assert.equal(pc.orders.at(-1)!["outside"], true, "o que veio de fora fica marcado para o Word o abrir protegido");
  await assert.rejects(saveDocument(pc, find, "Carta.docx [cccccccccccc]", "Documentos/a.docx"), /já não existe/);
  offerDocuments(undefined);
});

test("se o arquivo mudar a meio, não mistura as duas versões", async () => {
  const pc = disk(Buffer.alloc(PIECE + 1));
  const { call } = pc;
  pc.call = async function (action, params) { const piece = await call.call(this, action, params); this.modified = "2"; return piece; };
  await assert.rejects(fetchDocument(pc, "Documentos/luz.pdf"), /mudou/);
});
