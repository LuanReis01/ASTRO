import assert from "node:assert/strict";
import { test } from "node:test";
import { AGENT_TOOLS, consumeApproval, decide, RULES } from "@astro/policy";
import { createGuard, DOCUMENT, PLAN, RESEARCH, TASKS } from "../src/guard.ts";
import { Seen } from "../src/links.ts";
import type { Run } from "../src/runs.ts";

const KEY = "agent:pesquisa:subagent:astro-1";
const setup = (exposed = false) => {
  const run: Run = { agent: "pesquisa", seen: new Seen(["https://a.pt/x"]), calls: new Map(), texts: new Map(), offline: false };
  return createGuard(async () => exposed, (key) => (key === KEY ? run : undefined));
};
const main = (toolName: string, params: object = {}, extra: object = {}) =>
  ({ toolName, params: params as Record<string, unknown>, toolCallId: "t", runId: "r", sessionId: "s", sessionKey: "agent:main:a", senderIsOwner: true, ...extra });

test("só o dono chama agentes e mexe na lista", async () => {
  for (const name of [RESEARCH, DOCUMENT, PLAN, TASKS]) {
    assert.equal((await setup().before(main(name, { action: "list" }, { senderIsOwner: false })))?.block, true);
    assert.equal(await setup().before(main(name, { action: "list" })), undefined);
  }
});

test("depois de conteúdo externo, só o que muda a lista pede autorização, e só a aprovação deixa prova", async () => {
  const guard = setup(true);
  assert.equal(await guard.before(main(RESEARCH)), undefined);
  assert.equal(await guard.before(main(TASKS, { action: "list" })), undefined);
  for (const [name, params] of [[PLAN, { task: "x" }], [TASKS, { action: "add" }], [TASKS, {}]] as const) {
    const asked = (await guard.before(main(name, params, { runId: "externo" })))?.requireApproval;
    assert.ok(asked);
    asked.onResolution("deny");
    assert.equal(consumeApproval("externo", "t"), false);
    asked.onResolution("allow-once");
    assert.equal(consumeApproval("externo", "t"), true);
  }
  // Sem saber que conversa é, não se assume que está limpa.
  assert.ok((await setup().before(main(PLAN, {}, { sessionId: undefined })))?.requireApproval);
});

test("um agente só trabalha num trabalho entregue, e com limites", async () => {
  const guard = setup();
  const inside = (toolName: string, url = "https://a.pt/x", sessionKey = KEY) => guard.before({ toolName, params: { url }, toolCallId: "t", runId: "r", sessionKey });
  assert.equal((await inside("web_search", "", "agent:pesquisa:main"))?.block, true);
  assert.equal(await inside("web_fetch"), undefined);
  assert.match((await inside("web_fetch", "https://a.pt/x?d=1"))!.blockReason!, /só pode abrir/);
  for (let i = 0; i < 10; i++) await inside("web_fetch");
  assert.match((await inside("web_fetch"))!.blockReason!, /limite/);
  assert.match((await inside("astro_memory_search"))!.blockReason!, /limite/);
});

test("a política dá a cada agente só o que é dele", () => {
  const outcome = (toolName: string, agent?: keyof typeof AGENT_TOOLS, params = {}) => decide({ toolName, agent, params }, RULES, false).outcome;
  assert.equal(outcome("web_fetch"), "deny");
  assert.equal(outcome("web_fetch", "pesquisa"), "allow");
  assert.equal(outcome("web_fetch", "tarefas"), "deny");
  assert.equal(outcome(TASKS, "tarefas", { action: "add" }), "allow");
  assert.equal(outcome(TASKS, "pesquisa", { action: "list" }), "deny");
  for (const name of ["astro_memory_search", "sessions_list", "astro_mail_send", RESEARCH]) assert.equal(outcome(name, "pesquisa"), "deny", name);
});
