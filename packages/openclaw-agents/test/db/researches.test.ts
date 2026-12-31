import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { createTestDatabase, type TestDatabase } from "../../../memory/test/db/database.ts";
import { Seen } from "../../src/links.ts";
import { LongResearch } from "../../src/long.ts";
import { Late, type Order, type Run } from "../../src/runs.ts";
import { Researches } from "../../src/researches.ts";
import { createLongTool } from "../../src/tools.ts";

const PAGE = "https://loja.pt/x";
const FOUND = JSON.stringify([{ claim: "Custa 199 euros", url: PAGE, quote: "custa 199 euros" }]);
const here = new AbortController().signal;

describe("pesquisas longas", () => {
  let db: TestDatabase;
  let store: Researches;
  let orders: Order[];
  /** O que o agente faz em cada etapa. */
  let act: (stage: "plan" | "ask" | "review" | "write", order: Order) => string | Promise<string>;
  let resting: boolean;
  let paused: boolean;
  /** O que cada etapa gasta. */
  let cost: number;
  const stageOf = ({ brief }: Order) => brief.includes("só planeia") ? "plan" : brief.includes("investiga só") ? "ask" : brief.includes("só revê") ? "review" : "write";
  const start = () => new LongResearch(store, {
    documents: () => [], pages: async () => undefined, files: async () => [], save: async () => {}, resting: () => resting, paused: async () => paused, clock: () => "Agora", warn: () => {},
    async work(order) {
      orders.push(order);
      const run: Run = { agent: "pesquisa", seen: new Seen(), calls: new Map(), texts: new Map([[PAGE, "O X custa 199 euros"]]), offline: order.offline ?? false, turns: 0 };
      return { report: await act(stageOf(order), order), run, spent: cost };
    },
  });
  const stages = () => orders.map(stageOf);
  const add = (minutes = 15) => store.add({ title: "Aspiradores", task: "Compare aspiradores", minutes, sessionKey: "agent:main:a", links: [] });

  before(async () => { db = await createTestDatabase(); store = new Researches(db.pool); });
  beforeEach(async () => {
    await db.pool.query("truncate memory.researches restart identity");
    [orders, resting, paused, cost] = [[], false, false, 100];
    act = (stage) => ({ plan: '["Preço?","Ruído?"]', ask: FOUND, review: "[]", write: "Compre o X [1]." })[stage];
  });
  after(() => db?.drop());

  test("planeia, investiga, revê e escreve, e só pesquisa quando investiga", async () => {
    await add();
    assert.equal(await start().turn(here), true);
    assert.deepEqual(stages(), ["plan", "ask", "ask", "review", "write"]);
    assert.deepEqual(orders.map(({ offline }) => offline === true), [true, false, false, true, true]);
    const done = (await store.get(1))!;
    assert.equal(done.status, "done");
    assert.equal(done.report, `Compre o X [[1]](${PAGE}).\n\n**Fontes**\n\n1. ${PAGE}`);
    assert.equal(done.state.findings!.length, 1, "a mesma descoberta não conta duas vezes");
    assert.equal(done.state.findings![0]!.confirmed, true);
    assert.equal(await start().turn(here), false);
  });

  test("a revisão acrescenta perguntas, mas não sem fim", async () => {
    await add();
    act = (stage) => ({ plan: '["Preço?"]', ask: FOUND, review: '["E a garantia?"]', write: "Fim." })[stage];
    await start().turn(here);
    assert.deepEqual(stages(), ["plan", "ask", "review", "ask", "review", "ask", "write"]);
  });

  test("com o tempo gasto, deixa de investigar e escreve", async () => {
    await add(5);
    act = async (stage) => {
      if (stage === "ask") await db.pool.query("update memory.researches set spent_ms = 299000");
      return { plan: '["Preço?","Ruído?"]', ask: FOUND, review: "[]", write: "Fim [1]." }[stage];
    };
    await start().turn(here);
    assert.deepEqual(stages(), ["plan", "ask", "write"]);
    assert.match(orders.at(-1)!.task, /Por investigar: \["Ruído\?"\]/);
  });

  test("quando o que resta do plano é para a pessoa, espera sem perder nada, e com finish escreve já", async () => {
    await add();
    act = (stage) => { if (orders.length === 2) paused = true; return { plan: '["Preço?","Ruído?"]', ask: FOUND, review: "[]", write: "Fim." }[stage]; };
    assert.equal(await start().turn(here), false);
    assert.equal(await start().turn(here), false);
    assert.deepEqual(stages(), ["plan", "ask"]);
    const waiting = (await store.get(1))!;
    assert.deepEqual([waiting.failures, waiting.state.asked, waiting.state.spent], [0, 1, 200]);
    await store.finish(1);
    await start().turn(here);
    assert.deepEqual(stages(), ["plan", "ask", "write"]);
    assert.equal((await store.get(1))!.status, "done");
  });

  test("uma pesquisa que já gastou o máximo dela escreve com o que tem", async () => {
    await add(60);
    cost = 1_300_000;
    await start().turn(here);
    assert.deepEqual(stages(), ["plan", "ask", "write"]);
  });

  test("um reinício continua de onde estava", async () => {
    await add();
    const gateway = new AbortController();
    act = (stage, { signal }) => stage === "ask" && orders.length === 3
      ? new Promise((_, fail) => { signal!.addEventListener("abort", () => fail(new Error("parado"))); gateway.abort(); })
      : { plan: '["Preço?","Ruído?"]', ask: FOUND, review: "[]", write: "Fim." }[stage];
    await start().turn(gateway.signal);
    assert.equal((await store.get(1))!.failures, 0);
    orders = [];
    await start().turn(here);
    assert.deepEqual(stages(), ["ask", "review", "write"]);
  });

  test("sem plano, tenta mais tarde; quando desiste, entrega o que descobriu", async () => {
    await add();
    act = (stage) => { if (stage === "review") throw new Error("session limit"); return { plan: '["Preço?"]', ask: FOUND, write: "" }[stage]; };
    await start().turn(here);
    assert.deepEqual([(await store.get(1))!.status, (await store.get(1))!.failures], ["waiting", 1]);
    assert.equal(await start().turn(here), false, "espera antes de tentar outra vez");
    await db.pool.query("update memory.researches set next_at = now(), failures = 5");
    await start().turn(here);
    const done = (await store.get(1))!;
    assert.equal(done.status, "done");
    assert.match(done.report!, /Não consegui escrever o relatório.*Custa 199 euros \[\[1\]\]/s);
  });

  test("uma pergunta que demora demais não deita fora as outras", async () => {
    await add();
    act = (stage, { task }) => { if (stage === "ask" && task.includes("etapa: Preço?")) throw new Late("tarde"); return { plan: '["Preço?","Ruído?"]', ask: FOUND, review: "[]", write: "Fim." }[stage]; };
    await start().turn(here);
    assert.deepEqual(stages(), ["plan", "ask", "ask", "review", "write"]);
  });

  test("a pessoa pode acrescentar, encurtar e parar a meio", async () => {
    const long = start();
    let exposed = 0;
    const tool = createLongTool({ store, interrupt: (id) => long.interrupt(id), paused: () => undefined, expose: async () => { exposed++; } },
      { sessionKey: "agent:main:a", links: () => [], documents: () => [] }, { assertCurrent: () => {} });
    const ask = async (args: object) => (await tool.execute("c", args)).details as Record<string, any>;
    await ask({ action: "start", title: "Aspiradores", task: "Compare aspiradores", minutes: 30 });
    await assert.rejects(ask({ action: "start", title: "x", task: "x", minutes: 600 }), /5 a 60/);
    act = async (stage, { signal }) => {
      if (stage !== "ask") return { plan: '["Preço?","Ruído?","Peso?"]', review: "[]", write: "Fim." }[stage];
      if (orders.length === 2) { await ask({ action: "note", id: 1, note: "Só até 200 euros" }); return FOUND; }
      return new Promise((_, fail) => { signal!.addEventListener("abort", () => fail(new Error("interrompido"))); void ask({ action: "finish", id: 1 }); });
    };
    await long.turn(here);
    assert.deepEqual(stages(), ["plan", "ask", "ask", "write"]);
    assert.match(orders[2]!.task, /Só até 200 euros/);
    assert.equal((await ask({ action: "read", id: 1 }))["report"], "Fim.");
    assert.equal(exposed, 1);
    await assert.rejects(ask({ action: "stop", id: 1 }), /já acabou/);

    await ask({ action: "start", title: "Outra", task: "Outra" });
    orders = [];
    act = (_stage, { signal }) => new Promise((_, fail) => { signal!.addEventListener("abort", () => fail(new Error("interrompido"))); void ask({ action: "stop", id: 2 }); });
    await long.turn(here);
    assert.deepEqual([(await store.get(2))!.status, orders.length], ["stopped", 1]);
    assert.deepEqual((await store.unposted()).map(({ id }) => id), [1], "uma parada não entrega nada");
  });

  test("com o ASTRO parado não começa, e parar a meio não conta como falha", async () => {
    await add();
    resting = true;
    assert.equal(await start().turn(here), false);
    resting = false;
    act = () => { resting = true; throw new Error("travado"); };
    await start().turn(here);
    assert.deepEqual([(await store.get(1))!.status, (await store.get(1))!.failures], ["running", 0]);
  });

  test("o modelo sabe de cada relatório uma vez, e a fila tem um limite", async () => {
    await add();
    await start().turn(here);
    await store.posted(1);
    assert.equal((await store.untold("agent:main:b", "r")).length, 0);
    assert.equal((await store.untold("agent:main:a", "r")).length, 1);
    assert.equal((await store.untold("agent:main:a", "r")).length, 1, "a mesma resposta, noutro modelo");
    assert.equal((await store.untold("agent:main:a", "s")).length, 0);
    // A conversa que a pediu foi apagada: sabe dela aquela onde ficou.
    await store.posted(1, "agent:main:c");
    assert.equal((await store.untold("agent:main:c", "r")).length, 1);
    for (let i = 0; i < 5; i++) await add();
    await assert.rejects(add(), /Já há 5 trabalhos em segundo plano/);
  });
});
