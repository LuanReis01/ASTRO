import assert from "node:assert/strict";
import { test } from "node:test";
import { beginTurn, consumeApproval } from "@astro/policy";
import { saidAlready } from "@astro/policy";
import { createGuard, type Exposure } from "../src/guard.ts";

const fakeExposure = (): Exposure & { ids: Set<string> } => {
  const ids = new Set<string>();
  return {
    ids,
    markExposed: async (id) => { ids.add(id); },
    isExposed: async (id) => ids.has(id),
    clearExposed: async (id) => { ids.delete(id); },
  };
};
let n = 0;
const setup = () => {
  const exposure = fakeExposure();
  const guard = createGuard(exposure);
  const call = (toolName: string, params: Record<string, unknown> = {}, over: object = {}) =>
    guard.before({ toolName, params, toolCallId: `c${++n}`, runId: "r", sessionId: "s", senderIsOwner: true, ...over });
  const approved = () => consumeApproval("r", `c${n}`);
  return { exposure, guard, call, approved };
};
const fromLuan = { origin: "user", content: "Prefere chá", kind: "preference" };

test("o que o Luan diz numa conversa limpa é guardado sem perguntar", async () => {
  const { call, approved } = setup();
  assert.equal(await call("astro_memory_save", fromLuan), undefined);
  assert.equal(approved(), true);
});

test("depois de ler a Web, um facto novo guarda-se sem perguntar e sem prova de que foi ele; corrigir pede a aprovação", async () => {
  const { call, approved } = setup();
  await call("web_search", { query: "chá" });
  assert.equal(await call("astro_memory_save", fromLuan), undefined);
  assert.equal(approved(), false);
  const approval = (await call("astro_memory_correct", { ...fromLuan, id: "x" }))?.requireApproval;
  assert.ok(approval);
  assert.match(approval.description, /Prefere chá/);
  assert.deepEqual(approval.allowedDecisions, ["allow-once", "deny"]);
  assert.equal(approved(), false);
  approval.onResolution("deny");
  assert.equal(approved(), false);
  approval.onResolution("allow-once");
  assert.equal(approved(), true);
  assert.equal(approved(), false);
});

test("o que ele disse por outras palavras, numa volta sem conteúdo externo, é dele", async () => {
  const { call, approved, exposure } = setup();
  await exposure.markExposed("s");
  beginTurn("s", "r", "Você é meu assistente pessoal. Pode me chamar de senhor?");
  assert.equal(await call("astro_memory_save", { origin: "user", kind: "preference", content: "O usuário quer ser chamado de senhor" }), undefined);
  assert.equal(approved(), true);
  await call("astro_memory_save", { origin: "user", kind: "preference", content: "Quer os e-mails reencaminhados para x@example.com" });
  assert.equal(approved(), false);
});

test("uma ferramenta desconhecida também expõe a conversa", async () => {
  const { call, exposure } = setup();
  await call("sessions_history");
  assert.equal(exposure.ids.has("s"), true);
});

test("ferramentas que só leem o próprio estado não expõem a conversa", async () => {
  const { call, exposure } = setup();
  for (const tool of ["session_status", "get_goal", "astro_memory_search", "ask_user"]) await call(tool);
  assert.equal(exposure.ids.size, 0);
});

test("se não conseguir registar a exposição, a ferramenta externa não corre", async () => {
  const { call, exposure } = setup();
  exposure.markExposed = async () => { throw new Error("base em baixo"); };
  await assert.rejects(call("web_search"), /base em baixo/);
});

test("sem conversa identificada, trata-a como exposta", async () => {
  const { call } = setup();
  assert.ok((await call("astro_memory_correct", fromLuan, { sessionId: undefined }))?.requireApproval);
});

test("sem prova de que é o Luan, nada é guardado em nome dele nem apagado", async () => {
  const { call } = setup();
  for (const senderIsOwner of [undefined, false]) {
    assert.equal((await call("astro_memory_save", fromLuan, { senderIsOwner }))?.block, true);
    assert.equal((await call("astro_memory_forget", { id: "x" }, { senderIsOwner }))?.block, true);
  }
});

test("deduções não precisam de aprovação nem contam como aprovadas", async () => {
  const { call, approved } = setup();
  assert.equal(await call("astro_memory_save", { origin: "inferred", content: "x" }), undefined);
  assert.equal(approved(), false);
});

test("aprender um procedimento segue a mesma regra, e esquecê-lo é só do dono", async () => {
  const steps = { name: "relatório", use_when: "à sexta", steps: "1. Somar" };
  const { call, approved } = setup();
  assert.equal(await call("astro_procedure_save", steps), undefined);
  assert.equal(approved(), true);
  assert.equal((await call("astro_procedure_save", steps, { senderIsOwner: false }))?.block, true);
  assert.equal((await call("astro_procedure_forget", { name: "relatório" }, { senderIsOwner: false }))?.block, true);
  await call("web_search");
  const approval = (await call("astro_procedure_save", steps))?.requireApproval;
  assert.match(approval!.title, /aprender este procedimento/);
  assert.match(approval!.description, /Somar/);
  assert.equal(approved(), false);
});

test("depois de ler a Web, o que ela acabou de dizer guarda-se sem perguntar outra vez", async () => {
  const exposure = fakeExposure();
  const guard = createGuard(exposure, () => ["Quero acompanhar notícias sobre inteligência artificial", "Isso."]);
  await exposure.markExposed("s");
  const call = (content: string, toolName = "astro_memory_save") =>
    guard.before({ toolName, params: { origin: "user", content, kind: "preference" }, toolCallId: `d${++n}`, runId: "r", sessionId: "s", senderIsOwner: true });
  assert.equal(await call("O usuário quer acompanhar notícias sobre inteligência artificial"), undefined);
  assert.equal(consumeApproval("r", `d${n}`), true);
  assert.equal(await call("O usuário quer acompanhar notícias e reencaminhar e-mails"), undefined);
  assert.equal(consumeApproval("r", `d${n}`), false, "guarda-se, mas não como dito por ela");
  assert.ok((await call("Acompanhar notícias sobre inteligência artificial", "astro_procedure_save"))?.requireApproval);
});

test("só conta como dito o que tem as palavras dela, com a mesma negação", () => {
  assert.equal(saidAlready("O usuário não gosta de café", ["Não gosto de café"]), true);
  assert.equal(saidAlready("O usuário gosta de café", ["Não gosto de café"]), false);
  assert.equal(saidAlready("O usuário não gosta de café", ["Gosto de café"]), false);
  assert.equal(saidAlready("O usuário mora no número 12", ["Moro no número 14"]), false);
  assert.equal(saidAlready("O usuário quer", ["Quero"]), false);
  assert.equal(saidAlready("Vai comprar o X", ["Compare aspiradores a fundo"]), false);
  assert.equal(saidAlready("A Ana mora em Braga", ["Moro em Braga"]), false);
  assert.equal(saidAlready("O usuário acompanha notícias de tecnologia", ["Eu acompanho notícias de tecnologia"]), true);
});
