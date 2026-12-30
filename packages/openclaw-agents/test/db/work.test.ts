import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { createTestDatabase, type TestDatabase } from "../../../memory/test/db/database.ts";
import { Seen } from "../../src/links.ts";
import { LongResearch } from "../../src/long.ts";
import type { NewProgram } from "../../src/programs.ts";
import { Researches } from "../../src/researches.ts";
import { Late, type Order, type Run } from "../../src/runs.ts";

const PAGE = "https://loja.pt/x";
const here = new AbortController().signal;
type Stage = "plan" | "check" | "write" | "step";
const plan = (...steps: Array<[string, string]>) => JSON.stringify({ done_when: "Há um total", steps: steps.map(([agent, goal]) => ({ agent, goal })) });

describe("trabalhos longos com vários agentes", () => {
  let db: TestDatabase;
  let store: Researches;
  let orders: Order[];
  let saved: NewProgram[];
  let act: (stage: Stage, order: Order, run: Run) => string | Promise<string>;
  const stageOf = ({ brief }: Order): Stage => brief.includes("só planeia") ? "plan" : brief.includes("só verifica") ? "check" : brief.includes("resultado final") ? "write" : "step";
  const stages = () => orders.map((order) => (stageOf(order) === "step" ? `${order.agent}:${/Etapa a fazer: (.*)$/.exec(order.task)![1]}` : stageOf(order)));
  const start = () => new LongResearch(store, {
    resting: () => false, paused: async () => false, clock: () => "Agora", warn: () => {},
    documents: () => [{ id: "d1", name: "contrato.pdf" }] as never, files: async () => [{ name: "documento1.txt", text: "renda 650" }], save: async (one) => { saved.push(one); },
    async work(order) {
      orders.push(order);
      const run: Run = { agent: order.agent, seen: new Seen(order.links), calls: new Map(), texts: new Map(), offline: order.offline ?? false, turns: 0 };
      if (order.agent === "pesquisa") { run.seen.read(PAGE); run.seen.opened.add(PAGE); }
      if (order.agent === "programacao") run.program = { language: "python", code: "print(1)" };
      return { report: await act(stageOf(order), order, run), run, spent: 100 };
    },
  });
  const add = (more: object = {}) => store.add({ kind: "work", title: "Mudança", task: "Prepare a mudança", minutes: 30, sessionKey: "agent:main:a", links: [], ...more });
  const answers = (planned: string, more: Partial<Record<Stage, string>> = {}) => (stage: Stage) =>
    ({ plan: planned, step: `Feito, ver ${PAGE}`, check: '{"met":true,"why":"Há um total","steps":[]}', write: `São 900 euros (${PAGE}) e https://inventado.pt.`, ...more })[stage];

  before(async () => { db = await createTestDatabase(); store = new Researches(db.pool); });
  beforeEach(async () => { await db.pool.query("truncate memory.researches restart identity"); [orders, saved] = [[], []]; });
  after(() => db?.drop());

  test("divide, faz cada etapa com o seu agente, verifica e entrega com a prova", async () => {
    await add();
    act = answers(plan(["pesquisa", "Ver preços"], ["programacao", "Somar"], ["tarefas", "Mexer na lista"], ["escrita", "Comparar"]));
    await start().turn(here);
    assert.deepEqual(stages(), ["plan", "pesquisa:Ver preços", "programacao:Somar", "coordenacao:Comparar", "check", "write"]);
    assert.ok(orders.every(({ background }) => background));
    assert.deepEqual(orders.filter(({ agent }) => agent === "coordenacao").map(({ offline }) => offline), [true, true, true, true]);
    assert.match(orders[2]!.task, /Etapas anteriores .*Ver preços.*Feito/);
    const done = (await store.get(1))!;
    assert.equal(done.status, "done");
    assert.match(done.report!, /São 900 euros \(https:\/\/loja\.pt\/x\) e \[endereço não confirmado\]/);
    assert.match(done.report!, /✅ Ver preços \(1 página aberta\)\n- ✅ Somar \(programa executado, guardado como "Mudança \(trabalho 1, etapa 2\)"\)\n- ✅ Comparar \(escrita\)\n\n\*\*Critério cumprido\*\*: Há um total/);
    assert.equal(saved[0]!.name, "Mudança (trabalho 1, etapa 2)");
    assert.equal(done.state.spent, 600);
    assert.deepEqual(done.log.map(({ text }) => text.split(/[ :]/)[0]), ["Plano", "Está", "Feito", "Feito", "Feito", "Verificação", "Relatório"]);
  });

  test("sem página aberta ou programa que corra, a etapa falhou, diga o agente o que disser", async () => {
    await add();
    act = (stage, order, run) => { run.seen.opened.clear(); run.program = undefined; return answers(plan(["pesquisa", "Ver preços"], ["programacao", "Somar"]), { step: "Tudo certo, são 900." })(stage)!; };
    await start().turn(here);
    assert.deepEqual(stages(), ["plan", "pesquisa:Ver preços", "programacao:Somar", "check"]);
    const done = (await store.get(1))!;
    assert.equal(done.status, "failed");
    assert.match(done.report!, /Nenhuma etapa deu resultado.*❌ Ver preços \(falhou\).*❌ Somar/s);
  });

  test("a verificação pode pedir mais uma volta, e só uma; um veredicto que não se percebe não é um sim", async () => {
    await add();
    act = answers(plan(["pesquisa", "Ver preços"]), { check: '{"met":false,"why":"Falta o total","steps":[{"agent":"programacao","goal":"Somar"}]}' });
    await start().turn(here);
    assert.deepEqual(stages(), ["plan", "pesquisa:Ver preços", "check", "programacao:Somar", "check", "write"]);
    assert.match((await store.get(1))!.report!, /Critério não cumprido\*\*: Falta o total/);
    await add();
    act = answers(plan(["pesquisa", "Ver preços"]), { check: "Está ótimo!" });
    await start().turn(here);
    assert.match((await store.get(2))!.report!, /Critério não cumprido/);
  });

  test("o que se leu num documento não chega a quem pesquisa na Internet", async () => {
    await add({ documents: ["d1"], doneWhen: "Sei a renda" });
    act = answers(plan(["documentos", "Ler o contrato"], ["pesquisa", "Ver a lei"], ["programacao", "Somar"]), { step: "SEGREDO 650", check: '{"met":false,"why":"","steps":[{"agent":"pesquisa","goal":"Procurar SEGREDO 650"}]}' });
    await start().turn(here);
    assert.deepEqual(stages(), ["plan", "documentos:Ler o contrato", "pesquisa:Ver a lei", "programacao:Somar", "check", "write"]);
    assert.doesNotMatch(orders[2]!.task, /SEGREDO/);
    assert.match(orders[3]!.task, /SEGREDO/);
    assert.deepEqual(orders[1]!.documents, { sessionKey: "agent:main:a", ids: ["d1"] });
    assert.equal(orders[3]!.files!.length, 1);
    assert.match(orders[4]!.task, /Critério: Sei a renda/);
  });

  test("pausar a meio guarda o que está feito, deixa passar outro, e continua de onde estava", async () => {
    await add(); await add({ title: "Outra" });
    const long = start();
    const done = answers(plan(["pesquisa", "Ver preços"], ["programacao", "Somar"]));
    act = (stage, { signal }) => stage !== "step" || orders.length !== 3 ? done(stage)!
      : new Promise((_, fail) => { signal!.addEventListener("abort", () => fail(new Error("interrompido"))); void store.pause(1).then(() => long.interrupt(1)); });
    await long.turn(here);
    const held = (await store.get(1))!;
    assert.deepEqual([held.held, held.status, held.failures, held.state.steps!.map(({ status }) => status)], [true, "waiting", 0, ["done", undefined]]);
    assert.equal(await store.pause(1), false);
    await long.turn(here);
    assert.equal((await store.get(2))!.status, "done", "a pausa solta a vez");
    assert.equal(await long.turn(here), false);
    orders = [];
    assert.equal(await store.resume(1), true);
    act = done;
    await long.turn(here);
    assert.deepEqual(stages(), ["programacao:Somar", "check", "write"]);
    assert.match((await store.get(1))!.log.map(({ text }) => text).join("|"), /Em pausa, a seu pedido\|Continuo de onde parei/);
  });

  test("acabar já escreve com o que há, e o que não se fez fica à vista", async () => {
    await add();
    const done = answers(plan(["pesquisa", "Ver preços"], ["programacao", "Somar"]));
    act = async (stage) => { if (orders.length === 2) await store.finish(1); return done(stage)!; };
    await start().turn(here);
    assert.deepEqual(stages(), ["plan", "pesquisa:Ver preços", "write"]);
    assert.match((await store.get(1))!.report!, /⏸️ Somar \(não se fez\)\n\nO resultado não chegou a ser verificado/);
  });

  test("uma etapa que demora demais falha sozinha; sem agentes, tenta mais tarde e no fim entrega o que há", async () => {
    await add();
    const done = answers(plan(["pesquisa", "Ver preços"], ["escrita", "Comparar"]));
    act = (stage, order) => { if (order.task.endsWith("Comparar")) throw new Late("tarde"); if (stage === "check") throw new Error("limite"); return done(stage)!; };
    await start().turn(here);
    const waiting = (await store.get(1))!;
    assert.deepEqual([waiting.status, waiting.failures, waiting.state.steps!.map(({ status }) => status)], ["waiting", 1, ["done", "failed"]]);
    await db.pool.query("update memory.researches set next_at = now(), failures = 5");
    await start().turn(here);
    assert.match((await store.get(1))!.report!, /Não consegui escrever o resultado final.*\*\*Ver preços\*\*.*❌ Comparar \(falhou\)/s);
  });

  test("um plano que não se percebe não para o trabalho", async () => {
    await add();
    act = answers("Vou já tratar disso.");
    await start().turn(here);
    assert.deepEqual(stages(), ["plan", "pesquisa:Prepare a mudança", "check", "write"]);
  });
});
