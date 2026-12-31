import assert from "node:assert/strict";
import { test } from "node:test";
import type { Doc } from "../app/files.ts";
import { whatsapp } from "../app/drafts.ts";
import { byTurn, draftsByTurn } from "../app/made-by.ts";
import type { Entry } from "../app/transcript.ts";

const entry = (id: string, role: Entry["role"], sendId?: string): Entry => ({ id, role, text: id, seq: 0, attachments: 0, ...(sendId && { sendId }) });
const doc = (id: string, runId?: string): Doc => ({ id, name: id, kind: "word", pages: 1, made: { ...(runId && { runId }), version: 1, at: 0, mimeType: "x" } });

test("um documento aparece no fim da resposta que o fez", () => {
  const entries = [entry("u1", "user", "r1"), entry("a1", "assistant"), entry("a2", "assistant"), entry("u2", "user", "r2")];
  const found = byTurn(entries, [doc("d1", "r1"), doc("d2", "r2"), doc("d3", "antigo"), { id: "foto", name: "x", kind: "photo", pages: 1, sendId: "r1" }]);
  assert.deepEqual([...found].map(([id, docs]) => [id, docs.map((one) => one.id)]), [["a2", ["d1"]], ["u2", ["d2"]]]);
  assert.equal(byTurn([], [doc("d1", "r1")]).size, 0);
});

test("uma mensagem por enviar aparece na resposta que a fez, e abre o WhatsApp com o texto certo", () => {
  const draft = { id: "m1", text: "Chego às 8h & levo o vinho?\n#jantar", runId: "r1", at: 0 };
  assert.deepEqual([...draftsByTurn([entry("u1", "user", "r1"), entry("a1", "assistant")], [draft])], [["a1", [draft]]]);
  assert.equal(new URL(whatsapp(draft)).searchParams.get("text"), draft.text);
  assert.equal(new URL(whatsapp(draft)).pathname, "/");
  assert.equal(new URL(whatsapp({ ...draft, phone: "+351912345678" })).pathname, "/351912345678");
});
