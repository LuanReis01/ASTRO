import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { recordApproval, RULES } from "@astro/policy";
import { Hub, type Order } from "../src/hub.ts";
import { ACTIONS, check, createTool } from "../src/tools.ts";

const dir = mkdtempSync(join(tmpdir(), "astro-pc-"));
after(() => rmSync(dir, { recursive: true, force: true }));
let files = 0;
const newHub = (hold = 200) => new Hub(join(dir, `${++files}`, "computador.json"), hold);
const here = new AbortController().signal;

test("a chave não fica guardada, e um PC novo substitui o anterior", () => {
  const file = join(dir, "chaves", "computador.json");
  const hub = new Hub(file);
  assert.equal(hub.knows("qualquer-coisa-aqui"), false);
  const first = hub.register("PC");
  assert.ok(hub.knows(first));
  assert.ok(!readFileSync(file, "utf8").includes(first));
  assert.ok(new Hub(file).knows(first), "continua depois de reiniciar");
  const second = hub.register("PC novo");
  assert.deepEqual([hub.knows(first), hub.knows(second)], [false, true]);
});

test("uma ordem chega ao PC que espera, e a resposta a quem pediu", async () => {
  const hub = newHub();
  const waiting = hub.next(undefined, here);
  const called = hub.call("status", {}, 1000);
  const order = (await waiting) as Order;
  assert.equal(order.action, "status");
  assert.ok(hub.wanted(order.id));
  const idle = hub.next({ id: order.id, ok: true, result: { on: true } }, here);
  assert.deepEqual(await called, { on: true });
  assert.equal(hub.wanted(order.id), false);
  assert.equal(await idle, undefined);
});

test("com o PC desligado, nada fica à espera para mais tarde", async () => {
  const hub = newHub();
  await assert.rejects(hub.call("shutdown", {}, 1000), /desligado/);
  assert.equal(await hub.next(undefined, here), undefined);
});

test("uma ordem interrompida ou fora de tempo não chega ao PC, e diz se já tinha chegado", async () => {
  const hub = newHub();
  await hub.next(undefined, here);
  await assert.rejects(hub.call("run", {}, 20), /não chegou a receber/);
  const stop = new AbortController();
  const called = hub.call("run", {}, 1000, stop.signal);
  stop.abort();
  await assert.rejects(called, /não chegou a receber/);
  assert.equal(await hub.next(undefined, here), undefined);
  const waiting = hub.next(undefined, here);
  const late = assert.rejects(hub.call("run", {}, 50), /pode tê-la cumprido/);
  const order = (await waiting) as Order;
  await late;
  assert.equal(hub.wanted(order.id), false, "o PC sabe que já ninguém quer a tarefa");
});

test("ao suspender, entrega o resultado e fica logo desligado", async () => {
  const hub = newHub();
  const waiting = hub.next(undefined, here);
  const called = hub.call("suspend", {}, 1000);
  hub.leave({ id: ((await waiting) as Order).id, ok: true, result: "ok" });
  assert.equal(await called, "ok");
  assert.equal(hub.online, false);
});

test("se a ligação do PC cair, deixa de contar como à espera", async () => {
  const hub = newHub(60_000);
  const gone = new AbortController();
  const waiting = hub.next(undefined, gone.signal);
  gone.abort();
  assert.equal(await waiting, undefined);
});

test("cada ação tem um nível na política, e as que pedem autorização são as de nível 2 e 3", () => {
  const { actions } = RULES["astro_pc"] as { actions: Record<string, number> };
  assert.deepEqual(Object.keys(actions).sort(), Object.keys(ACTIONS).sort());
  for (const [name, spec] of Object.entries(ACTIONS)) assert.equal(spec.approved === true, actions[name]! > 1, name);
});

test("recusa ações inventadas, parâmetros a mais e a menos", () => {
  for (const bad of [{ action: "exec" }, { action: "constructor" }, { action: "read" }, { action: "lock", path: "x" }, { action: "move", path: "Documentos/a.txt" }, { action: "sound" },
    { action: "window" }, { action: "window", place: "left", monitor: 2 }, { action: "app_volume", target: "Spotify" }]) {
    assert.throws(() => check(bad), JSON.stringify(bad));
  }
});

test("sem prova da autorização não manda nada; com ela, só uma vez", async () => {
  const hub = newHub();
  let exposed = 0;
  const tool = createTool(hub, { runId: "r", assertCurrent: () => {}, expose: async () => { exposed += 1; } });
  await assert.rejects(tool.execute("c", { action: "shutdown" }), /autorização/);
  recordApproval("r", "c");
  const waiting = hub.next(undefined, here);
  const done = tool.execute("c", { action: "shutdown" });
  hub.leave({ id: ((await waiting) as Order).id, ok: true, result: { shutting_down: true } });
  assert.match((await done).content[0]!.text, /shutting_down/);
  await assert.rejects(tool.execute("c", { action: "shutdown" }), /autorização/);
  assert.equal(exposed, 0);
  await assert.rejects(tool.execute("d", { action: "read", path: "Documentos/a.txt" }), /desligado/);
  assert.equal(exposed, 1);
  assert.match((await tool.execute("e", { action: "status" })).content[0]!.text, /"on":false/);
});
