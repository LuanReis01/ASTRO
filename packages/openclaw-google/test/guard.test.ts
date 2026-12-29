import assert from "node:assert/strict";
import { test } from "node:test";
import { consumeApproval } from "@astro/policy";
import { createGuard } from "../src/guard.ts";

const guard = createGuard(async (sessionId) => sessionId === "lida");
const call = { toolName: "astro_calendar_create", params: { title: "Dentista", date: "2026-12-28" }, toolCallId: "c", runId: "r", senderIsOwner: true };

test("a pedido do dono, cria sem perguntar; depois de ler conteúdo externo, pergunta", async () => {
  assert.equal(await guard.before({ ...call, sessionId: "limpa" }), undefined);
  assert.equal(consumeApproval("r", "c"), true);
  for (const sessionId of ["lida", undefined]) {
    const asked = (await guard.before({ ...call, sessionId }))?.requireApproval;
    assert.match(asked!.description, /Dentista/);
    asked!.onResolution("deny");
    assert.equal(consumeApproval("r", "c"), false);
    asked!.onResolution("allow-once");
    assert.equal(consumeApproval("r", "c"), true);
  }
});

test("quem não é o dono não chega a nenhuma das ferramentas", async () => {
  for (const toolName of ["astro_calendar_list", "astro_calendar_create", "astro_mail_search", "astro_mail_read", "astro_mail_send"]) {
    assert.equal((await guard.before({ ...call, toolName, senderIsOwner: false }))?.block, true, toolName);
  }
  assert.equal(await guard.before({ ...call, toolName: "web_search", senderIsOwner: false }), undefined);
});

test("ligar um aviso de e-mail não pergunta; pará-lo depois de ler conteúdo externo, sim", async () => {
  const watch = { ...call, toolName: "astro_mail_watch", toolCallId: "w" };
  assert.equal(await guard.before({ ...watch, params: { action: "add", from: "Ana" }, sessionId: "lida" }), undefined);
  const stop = { ...watch, params: { action: "remove", id: 1 } };
  assert.equal(await guard.before({ ...stop, sessionId: "limpa" }), undefined);
  assert.equal(consumeApproval("r", "w"), true);
  assert.match((await guard.before({ ...stop, sessionId: "lida" }))!.requireApproval!.title, /parar de avisar/);
  assert.equal(consumeApproval("r", "w"), false);
  assert.equal((await guard.before({ ...stop, senderIsOwner: false }))?.block, true);
});
