import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { createTestDatabase, type TestDatabase } from "../../../memory/test/db/database.ts";
import { Errands } from "../../src/errands.ts";
import { Late } from "../../src/runs.ts";
import { Researches, type Research } from "../../src/researches.ts";
import { createLongTool, inBackground } from "../../src/tools.ts";

const here = new AbortController().signal;
const conversation = { sessionKey: "agent:main:a", links: () => [], documents: () => [] };

describe("pedidos em segundo plano", () => {
  let db: TestDatabase;
  let store: Researches;
  let told: number;
  /** O agente: devolve o relatório, ou espera por `finish`. */
  let act: (one: Research, signal: AbortSignal) => Promise<string>;
  const start = () => new Errands(store, { perform: (_errand, one, signal) => act(one, signal), resting: () => false, ended: async () => { told++; }, warn: () => {} });
  const add = (title = "aspiradores") => inBackground(store, conversation, () => {})({ tool: "research", title, task: "Compare aspiradores", searches: ["a"] }) as Promise<{ in_background: boolean; id: number }>;
  const until = async (id: number, status: string) => {
    for (const end = Date.now() + 5_000; ;) {
      const one = (await store.get(id))!;
      if (one.status === status) return one;
      assert.ok(Date.now() < end, `ficou em ${one.status}`);
      await new Promise((ok) => setTimeout(ok, 20));
    }
  };
  const stuck = (_one: Research, signal: AbortSignal) => new Promise<string>((_, fail) => signal.addEventListener("abort", () => fail(new Error("interrompido"))));

  before(async () => { db = await createTestDatabase(); store = new Researches(db.pool); });
  beforeEach(async () => { told = 0; await db.pool.query("truncate memory.researches restart identity"); });
  after(() => db?.drop());

  test("responde logo, faz o trabalho à parte e guarda a conclusão para dizer", async () => {
    act = async () => "Em voz alta: Compre o X.\n\nRelatório.";
    const answer = await add();
    assert.equal(answer.in_background, true);
    const errands = start();
    await errands.turn(here);
    const done = await until(answer.id, "done");
    assert.deepEqual([done.report, done.state.aloud], ["Relatório.", "Compre o X."]);
    await new Promise((ok) => setTimeout(ok, 50));
    assert.equal(told, 1);
  });

  test("dois ao mesmo tempo, os outros esperam, e um trabalho longo não os atrasa nem os leva", async () => {
    await store.add({ title: "Longa", task: "x", minutes: 5, sessionKey: "a", links: [] });
    act = stuck;
    for (const title of ["um", "dois", "três"]) await add(title);
    const errands = start();
    await errands.turn(here);
    assert.deepEqual((await store.active()).map(({ title, status }) => [title, status]), [["Longa", "waiting"], ["um", "running"], ["dois", "running"], ["três", "waiting"]]);
    assert.equal((await store.next())!.title, "Longa");
    assert.equal(await store.next().then((one) => one?.title), "Longa", "a fila dos longos não leva os curtos");
    await store.stop(2);
    errands.interrupt(2);
    await until(4, "running");
    assert.equal((await store.get(2))!.status, "stopped");
    assert.equal(told, 0, "o que se mandou parar não se anuncia");
  });

  test("uma correção recomeça com ela, e finish não serve", async () => {
    const seen: string[][] = [];
    act = (one, signal) => { seen.push([...one.notes]); return one.notes.length ? Promise.resolve("Feito.") : stuck(one, signal); };
    const { id } = await add();
    const errands = start();
    await errands.turn(here);
    await new Promise((ok) => setTimeout(ok, 100));
    const tool = createLongTool({ store, interrupt: (one) => errands.interrupt(one), paused: () => undefined, expose: async () => {} }, conversation, { assertCurrent: () => {} });
    await assert.rejects(tool.execute("c", { action: "finish", id }), /curto/);
    await tool.execute("c", { action: "note", id, note: "Sem fio" });
    assert.equal((await until(id, "done")).report, "Feito.");
    assert.deepEqual(seen, [[], ["Sem fio"]]);
  });

  test("um reinício a meio recomeça, e uma falha diz-se", async () => {
    const off = new AbortController();
    act = stuck;
    const { id } = await add();
    await start().turn(off.signal);
    await new Promise((ok) => setTimeout(ok, 50));
    off.abort();
    await new Promise((ok) => setTimeout(ok, 50));
    assert.equal((await store.get(id))!.status, "running");
    act = async () => { throw new Late("x"); };
    await start().turn(here);
    assert.match((await until(id, "failed")).report!, /demorou demais/);
  });
});
