import assert from "node:assert/strict";
import { test } from "node:test";
import { AGENT_TOOLS, beginTurn, consumeApproval, decide, RULES } from "@astro/policy";
import { CODE, createGuard, DOCUMENT, PLAN, READ, RESEARCH, RUN, TASKS } from "../src/guard.ts";
import { Seen } from "../src/links.ts";
import type { Run } from "../src/runs.ts";

const KEY = "agent:pesquisa:subagent:astro-1";
const setup = (exposed = false, most?: number, calls = new Map<string, number>()) => {
  const run: Run = { agent: "pesquisa", seen: new Seen(["https://a.pt/x"]), calls, texts: new Map(), offline: false, turns: 0, most };
  return createGuard(async () => exposed, (key) => (key === KEY ? run : undefined));
};
const main = (toolName: string, params: object = {}, extra: object = {}) =>
  ({ toolName, params: params as Record<string, unknown>, toolCallId: "t", runId: "r", sessionId: "s", sessionKey: "agent:main:a", senderIsOwner: true, ...extra });

test("só o dono chama agentes e mexe na lista", async () => {
  for (const name of [RESEARCH, DOCUMENT, PLAN, TASKS, CODE]) {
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
  const inside = (toolName: string, sessionKey = KEY, from = guard) => from.before({ toolName, params: {}, toolCallId: "t", runId: "r", sessionKey });
  assert.equal((await inside("web_search", "agent:pesquisa:main"))?.block, true);
  for (let i = 0; i < 8; i++) assert.equal(await inside(READ), undefined);
  assert.match((await inside(READ))!.blockReason!, /limite/);
  assert.equal(await inside("web_search"), undefined);
  assert.match((await inside("astro_memory_search"))!.blockReason!, /limite/);
  // Com alguém à espera, conta tudo junto.
  const calls = new Map<string, number>();
  const hurried = setup(false, 3, calls);
  for (const name of [READ, "web_search", READ]) assert.equal(await inside(name, KEY, hurried), undefined);
  assert.match((await inside(READ, KEY, hurried))!.blockReason!, /limite/);
  assert.deepEqual([...calls], [[READ, 2], ["web_search", 1]], "o que se recusou não conta como feito");
});

test("a política dá a cada agente só o que é dele", () => {
  const outcome = (toolName: string, agent?: keyof typeof AGENT_TOOLS, params = {}) => decide({ toolName, agent, params }, RULES, false).outcome;
  assert.equal(outcome("web_fetch"), "deny");
  assert.equal(outcome("web_fetch", "pesquisa"), "deny");
  assert.equal(outcome(READ), "deny");
  assert.equal(outcome(READ, "pesquisa"), "allow");
  assert.equal(outcome(READ, "tarefas"), "deny");
  assert.equal(outcome(TASKS, "tarefas", { action: "add" }), "allow");
  assert.equal(outcome(TASKS, "pesquisa", { action: "list" }), "deny");
  assert.equal(outcome(RUN), "deny", "só o agente de programação executa código");
  assert.equal(outcome(RUN, "programacao"), "allow");
  assert.equal(outcome(CODE, "programacao", { action: "write" }), "deny");
  for (const agent of ["auditor", "coordenacao"] as const) for (const name of [READ, RUN, TASKS, "web_search", "astro_memory_search"]) assert.equal(outcome(name, agent, { action: "list" }), "deny", `${agent} ${name}`);
  for (const name of ["web_search", "astro_memory_search", "astro_pc"]) assert.equal(outcome(name, "programacao", { action: "run" }), "deny", name);
  for (const name of ["astro_memory_search", "sessions_list", "astro_mail_send", RESEARCH]) assert.equal(outcome(name, "pesquisa"), "deny", name);
});

test("numa conversa que já leu conteúdo externo, o que ele pede agora para a lista faz-se logo", async () => {
  const guard = setup(true);
  beginTurn("s", "compras", "Crie uma lista de compras com Coca-Cola Zero.");
  const add = (title: string) => guard.before(main(TASKS, { action: "add", tasks: [{ title }] }, { runId: "compras" }));
  assert.equal(await add("Comprar Coca-Cola Zero"), undefined);
  assert.equal(consumeApproval("compras", "t"), true);
  assert.ok((await add("Enviar o relatório ao Zé"))?.requireApproval);
  assert.ok((await guard.before(main(PLAN, { task: "Lista de compras" }, { runId: "compras" })))?.requireApproval);
});
