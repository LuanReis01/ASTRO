import assert from "node:assert/strict";
import { test } from "node:test";
import { consumeApproval, keepUndo, lastDone, recordApproval, UNDO_MS } from "@astro/policy";
import type { Agenda, NewEntry } from "../src/agenda.ts";
import { createGuard, TASK_MARK } from "../src/guard.ts";
import { answerOf } from "../src/host.ts";
import { asksTask, createTools } from "../src/tools.ts";
import { Undo } from "../src/undo.ts";

const setup = (runId = "r") => {
  const created: NewEntry[] = [];
  const cancelled: string[] = [];
  const stored = { id: "1", kind: "reminder", content: "Chá", repeat: "once", days: [], nextAt: new Date("2026-12-28T18:00Z"), sessionKey: "s" };
  const agenda = {
    create: async (entry: NewEntry) => { created.push(entry); return { ...stored, ...entry, days: entry.days ?? [] }; },
    get: async (id: string) => (id === "1" ? stored : undefined),
    cancel: async (id: string) => { cancelled.push(id); return true; },
    restore: async (id: string) => cancelled.splice(cancelled.indexOf(id), 1).length === 1,
  } as unknown as Agenda;
  const tools = createTools(agenda, "Europe/Lisbon", { sessionKey: "s", runId, assertCurrent: () => {} });
  const run = (name: string, params: object, approved = true) => {
    if (approved) recordApproval(runId, "c");
    return tools.find((t) => t.name === name)!.execute("c", params);
  };
  return { created, cancelled, run };
};
const reminder = { kind: "reminder", content: "Chá" };

test("traduz datas, horas e repetições", async () => {
  const { created, run } = setup();
  await run("astro_agenda_create", { ...reminder, date: "2026-12-28", time: "18:00" });
  await run("astro_agenda_create", { ...reminder, date: "2026-12-28" });
  await run("astro_agenda_create", { ...reminder, time: "08:00", repeat: "weekdays" });
  await run("astro_agenda_create", { ...reminder, time: "08:00", repeat: "weekly", days: ["sun", "tue", "tue"] });
  await run("astro_agenda_create", { ...reminder, in_minutes: 10 });
  assert.deepEqual(created.map(({ at, repeat, days }) => [at, repeat, days]), [
    ["2026-12-28T18:00", "once", []], ["2026-12-28T09:00", "once", []],
    ["08:00", "weekly", [1, 2, 3, 4, 5]], ["08:00", "weekly", [7, 2]], [{ inMinutes: 10 }, "once", []],
  ]);
});

test("recusa datas impossíveis e pedidos sem hora", async () => {
  const { created, run } = setup();
  for (const bad of [{}, { date: "2026-02-30" }, { date: "amanhã" }, { time: "25:00" }, { in_minutes: 0 }, { in_minutes: 5, time: "08:00" }, { time: "08:00", repeat: "hourly" }]) {
    await assert.rejects(run("astro_agenda_create", { ...reminder, ...bad }), Error, JSON.stringify(bad));
  }
  assert.deepEqual(created, []);
});

test("sem prova de autorização não marca nem cancela", async () => {
  const { created, cancelled, run } = setup();
  consumeApproval("r", "c");
  await assert.rejects(run("astro_agenda_create", { ...reminder, time: "08:00" }, false), /autorização/);
  await assert.rejects(run("astro_agenda_cancel", { id: "1", content: "Chá" }, false), /autorização/);
  assert.deepEqual([created, cancelled], [[], []]);
});

test("só cancela a entrada com o texto confirmado", async () => {
  const { cancelled, run } = setup();
  await assert.rejects(run("astro_agenda_cancel", { id: "1", content: "Café" }), /não corresponde/);
  await run("astro_agenda_cancel", { id: "1", content: "Chá" });
  assert.deepEqual(cancelled, ["1"]);
});

test("numa conversa que leu conteúdo externo, marcar pede aprovação", async () => {
  const guard = createGuard(async (id) => id === "suja");
  const call = (sessionId: string, over: object = {}) => guard.before({
    toolName: "astro_agenda_create", params: { ...reminder, time: "08:00" }, toolCallId: sessionId, runId: "g", sessionId, sessionKey: "agent:main:a", senderIsOwner: true, ...over,
  });
  assert.equal(await call("limpa"), undefined);
  assert.equal(consumeApproval("g", "limpa"), true);
  const { requireApproval } = (await call("suja"))!;
  assert.match(requireApproval!.description, /Chá/);
  requireApproval!.onResolution("deny");
  assert.equal(consumeApproval("g", "suja"), false);
  requireApproval!.onResolution("allow-once");
  assert.equal(consumeApproval("g", "suja"), true);
  assert.equal((await call("limpa", { senderIsOwner: false }))?.block, true);
});

test("um lembrete com as palavras que a pessoa acabou de dizer marca-se sem perguntar outra vez", async () => {
  const guard = createGuard(async () => true, undefined, () => ["Me lembra amanhã de ligar para o Rui às dez e de pagar a renda às onze."]);
  const before = (kind: string, content: string) => guard.before({ toolName: "astro_agenda_create", params: { kind, content }, toolCallId: "t9", runId: "r9", sessionId: "s", sessionKey: "k", senderIsOwner: true });
  assert.equal(await before("reminder", "Ligar para o Rui"), undefined);
  assert.equal(await before("reminder", "Pagar a renda"), undefined);
  // O que não veio dela, e uma tarefa que o ASTRO faria sozinho, continuam a perguntar.
  assert.ok((await before("reminder", "Enviar o código ao João"))?.requireApproval);
  assert.ok((await before("task", "Ligar para o Rui"))?.requireApproval);
});

test("uma tarefa agendada só consulta", async () => {
  const guard = createGuard(async () => false);
  const call = (toolName: string) => guard.before({
    toolName, params: {}, toolCallId: "t", runId: "t", sessionId: "t", sessionKey: `agent:main${TASK_MARK}1`, senderIsOwner: true,
  });
  for (const tool of ["astro_agenda_create", "astro_agenda_cancel", "astro_memory_save", "astro_memory_forget", "create_goal", "ask_user", "message"]) {
    assert.equal((await call(tool))?.block, true, tool);
  }
  assert.equal(await call("astro_memory_search"), undefined);
});

test("a resposta é a última mensagem do ASTRO", () => {
  assert.equal(answerOf([{ role: "assistant", content: "um" }, { role: "assistant", content: [{ type: "thinking" }, { type: "text", text: " dois " }] }, { role: "user", content: "x" }]), "dois");
  assert.equal(answerOf([]), "");
});

/** Uma chamada a astro_undo, com o guarda e a ferramenta. `answer` é o que a pessoa responde, se lhe perguntarem. */
function undoing() {
  const undo = new Undo(async (id) => id === "suja");
  const guard = createGuard(async () => false, undo);
  let turn = 0;
  return async (what: string, sessionId = "limpa", answer = "deny") => {
    const toolCallId = `undo-${++turn}`;
    const asked = await guard.before({ toolName: "astro_undo", params: { what }, toolCallId, runId: "u", sessionId, sessionKey: "agent:main:a", senderIsOwner: true });
    asked?.requireApproval?.onResolution(answer);
    const result = await undo.tool({ runId: "u", assertCurrent: () => {} }).execute(toolCallId, { what }).then(({ details }) => details, (error: Error) => error.message);
    return { asked: asked?.requireApproval?.description, result };
  };
}

test("desfaz tudo o que a última resposta mudou, da última para a primeira", async () => {
  const { created, cancelled, run } = setup("minha");
  const undo = undoing();
  keepUndo({ kind: "home", what: "antes", runId: "outra", undo: async () => assert.fail("era de outra resposta") });
  await run("astro_agenda_cancel", { id: "1", content: "Chá" });
  await run("astro_agenda_create", { ...reminder, content: "Café", time: "08:00" });
  assert.equal(created.length, 1);
  const { asked, result } = await undo("agenda");
  assert.equal(asked, undefined);
  assert.deepEqual(result, { undone: ['marcar na agenda "Café"', 'cancelar na agenda "Chá"'] });
  assert.equal(lastDone()[0]?.what, "antes", "um segundo pedido desfaz a resposta anterior");
  assert.deepEqual(cancelled, ["1"], "voltou a marcar o Chá e cancelou o Café");
});

test("não desfaz outra coisa em vez da que a pessoa quer", async () => {
  const undo = undoing();
  let volume = 0;
  keepUndo({ kind: "pc", what: "mudar o volume do PC", runId: "a", free: true, undo: async () => { volume += 1; } });
  assert.match(String((await undo("agenda")).result), /foi outra: mudar o volume do PC/);
  keepUndo({ kind: "pc", what: "fechar Word", runId: "b", why: "dá para abrir de novo com open." });
  assert.match(String((await undo("pc")).result), /não se desfaz. fechar Word: dá para abrir/);
  assert.equal(volume, 0);
  keepUndo({ kind: "pc", what: "velha", runId: "c", undo: async () => { volume += 1; } }, Date.now() - UNDO_MS - 1);
  assert.match(String((await undo("pc")).result), /Não fiz nada na última hora/);
  assert.equal(volume, 0);
});

test("o que falha a desfazer fica para se tentar outra vez", async () => {
  const undo = undoing();
  let on = false;
  keepUndo({ kind: "pc", what: "mover a.txt", runId: "d", undo: async () => { if (!on) throw new Error("O PC está desligado."); } });
  assert.deepEqual((await undo("pc")).result, { undone: [], failed: ["mover a.txt: O PC está desligado."] });
  on = true;
  assert.deepEqual((await undo("pc")).result, { undone: ["mover a.txt"] });
});

test("depois de ler conteúdo externo, desfazer pergunta e mostra o quê, menos o que nunca pergunta", async () => {
  const undo = undoing();
  keepUndo({ kind: "home", what: "mudar Luz", runId: "e", free: true, undo: async () => "mandei, mas o aparelho não confirmou" });
  assert.deepEqual(await undo("home", "suja"), { asked: undefined, result: { undone: ["mudar Luz (mandei, mas o aparelho não confirmou)"] } });
  keepUndo({ kind: "tasks", what: "mudar na lista \"Pão\"", runId: "f", undo: async () => {} });
  const refused = await undo("tasks", "suja");
  assert.match(refused.asked!, /mudar na lista/);
  assert.match(String(refused.result), /autorização/);
  assert.deepEqual((await undo("tasks", "suja", "allow-once")).result, { undone: ['mudar na lista "Pão"'] });
  const guard = createGuard(async () => false, new Undo(async () => false));
  assert.equal((await guard.before({ toolName: "astro_undo", params: {}, toolCallId: "x", sessionId: "limpa", sessionKey: "agent:main:a", senderIsOwner: false }))?.block, true);
});

test("tira o tipo que o modelo cola ao princípio do texto, e só esse", async () => {
  const { created, run } = setup();
  for (const content of ["reminder: Ligar para o Rui", "Task: ver o tempo", "Reunião: levar o portátil", "reminder:"]) {
    await run("astro_agenda_create", { ...reminder, content, in_minutes: 10 });
  }
  assert.deepEqual(created.map(({ content }) => content), ["Ligar para o Rui", "ver o tempo", "Reunião: levar o portátil", "reminder:"]);
});

test("sabe quando a pessoa quer que ele faça algo à hora, e não só um aviso", () => {
  for (const said of ["Todo dia às oito me diz a previsão do tempo.", "todos os dias as oito me diga a previsão do tempo", "Diz-me as notícias todas as manhãs", "Amanhã às nove me conta como está o trânsito"]) assert.ok(asksTask(said), said);
  for (const said of ["Todo dia às oito me diz para tomar o remédio", "Me lembra de ver a previsão do tempo às oito", "Me avisa daqui a vinte minutos para tirar o bolo", "Me diz que é hora de sair às dez", "Marca um lembrete para ligar ao Rui", ""]) assert.ok(!asksTask(said), said);
});
