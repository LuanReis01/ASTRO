import assert from "node:assert/strict";
import { test } from "node:test";
import { consumeApproval, recordApproval } from "@astro/policy";
import type { Agenda, NewEntry } from "../src/agenda.ts";
import { createGuard, TASK_MARK } from "../src/guard.ts";
import { answerOf } from "../src/host.ts";
import { createTools } from "../src/tools.ts";

const setup = () => {
  const created: NewEntry[] = [];
  const cancelled: string[] = [];
  const stored = { id: "1", kind: "reminder", content: "Chá", repeat: "once", days: [], nextAt: new Date("2026-12-28T18:00Z"), sessionKey: "s" };
  const agenda = {
    create: async (entry: NewEntry) => { created.push(entry); return { ...stored, ...entry, days: entry.days ?? [] }; },
    get: async (id: string) => (id === "1" ? stored : undefined),
    cancel: async (id: string) => { cancelled.push(id); return true; },
  } as unknown as Agenda;
  const tools = createTools(agenda, "Europe/Lisbon", { sessionKey: "s", runId: "r", assertCurrent: () => {} });
  const run = (name: string, params: object, approved = true) => {
    if (approved) recordApproval("r", "c");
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
