import assert from "node:assert/strict";
import { test } from "node:test";
import { createMessageTool, Drafts, readPhone } from "../src/message.ts";

test("deixa a mensagem pronta só na conversa onde foi pedida, e diz que não a enviou", async () => {
  const drafts = new Drafts();
  const tool = createMessageTool(drafts, { sessionKey: "a", runId: "r", assertCurrent: () => {} });
  const { content } = await tool.execute("m1", { text: " Chego às 8h ", name: "Ana", phone: "+351 912 345 678" });
  assert.match(content[0]!.text, /"sent":false/);
  assert.partialDeepStrictEqual(drafts.of("a"), [{ id: "m1", text: "Chego às 8h", name: "Ana", phone: "+351912345678", runId: "r" }]);
  assert.deepEqual(drafts.of("b"), []);
  await assert.rejects(tool.execute("m2", { text: " " }), /Falta text/);
  await assert.rejects(tool.execute("m3", { text: "Olá", phone: "912 345 678" }), /indicativo/);
  assert.equal(drafts.of("a").length, 1);
});

test("só aceita um número com o indicativo do país", () => {
  assert.equal(readPhone("+55 (11) 91234-5678"), "+5511912345678");
  for (const bad of ["912345678", "00351912345678", "+0123456789", "+351 91a", "+1"]) assert.throws(() => readPhone(bad), bad);
});
