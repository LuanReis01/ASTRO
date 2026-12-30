import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { SESSION, startFakeTask, TASK } from "../../../tests/integration/fake-task.ts";
import { check, fire, orderFor, takeTask, UNSURE } from "../src/handoff.ts";

describe("entrega à tarefa do Claude na nuvem", () => {
  let cloud: Awaited<ReturnType<typeof startFakeTask>>;
  before(async () => { cloud = await startFakeTask(); });
  beforeEach(() => { process.env["ASTRO_MELHORIAS_FALSO"] = cloud.url; });
  after(async () => { delete process.env["ASTRO_MELHORIAS_FALSO"]; await cloud.stop(); });

  test("confirmar o código não começa nenhum trabalho", async () => {
    await check(TASK);
    assert.deepEqual(cloud.started, []);
    await assert.rejects(check({ ...TASK, token: "outro" }), /já não serve/);
    await assert.rejects(check({ ...TASK, id: "trig_outra" }), /já não existe/);
  });

  test("um pedido aceite dá o endereço do trabalho", async () => {
    assert.deepEqual(await fire(TASK, "olá"), { kind: "sent", url: SESSION });
    assert.deepEqual(cloud.started, ["olá"]);
  });

  test("só se repete o que é certo não ter começado", async () => {
    cloud.failOnce({ status: 429, headers: { "retry-after": "120" } });
    assert.deepEqual(await fire(TASK, "x"), { kind: "later", seconds: 120 });
    cloud.failOnce({ status: 503 });
    assert.deepEqual(await fire(TASK, "x"), { kind: "later", seconds: 0 });
    cloud.failOnce({ status: 500 });
    assert.deepEqual(await fire(TASK, "x"), { kind: "failed", why: UNSURE });
    cloud.failOnce("cut");
    assert.deepEqual(await fire(TASK, "x"), { kind: "failed", why: UNSURE });
    process.env["ASTRO_MELHORIAS_FALSO"] = "http://127.0.0.1:59999"; // Porta sem ninguém.
    assert.deepEqual(await fire(TASK, "x"), { kind: "later", seconds: 0 });
  });

  test("o código de acesso sai do ambiente e só vai para a Anthropic", async () => {
    const env: NodeJS.ProcessEnv = { ASTRO_MELHORIAS_TAREFA: TASK.id, ASTRO_MELHORIAS_CODIGO: TASK.token };
    assert.deepEqual(takeTask(env), TASK);
    assert.deepEqual(env, {});
    assert.equal(takeTask({}), undefined);
    assert.throws(() => takeTask({ ASTRO_MELHORIAS_TAREFA: "../x", ASTRO_MELHORIAS_CODIGO: "y" }), /não é válida/);
    process.env["ASTRO_MELHORIAS_FALSO"] = "https://exemplo.org";
    await assert.rejects(check(TASK), /só aceita/);
  });

  test("o pedido leva o que se aprovou, com os ajustes", () => {
    const order = orderFor({ number: 3, title: "Voz", news: "n", benefit: "b", change: "c", risk: "r", sources: ["https://exemplo.org/"], status: "approved", adjustments: "só no PC", asked: false, outcome: null });
    assert.deepEqual(JSON.parse(order), { melhoria: 3, titulo: "Voz", novidade: "n", beneficio: "b", mudanca: "c", riscos: "r", fontes: ["https://exemplo.org/"], ajustes_do_dono: "só no PC" });
  });

  test("um pedido dele leva a ordem de o avisar quando acabar", () => {
    const order = JSON.parse(orderFor({ number: 4, title: "Ver câmeras", news: "n", benefit: "b", change: "c", risk: "r", sources: [], status: "approved", adjustments: "Mostre-me a câmera.", asked: true, outcome: null }));
    assert.match(order.ao_acabar, /settled\.ts.*título, sem lhe mudar nada.*rejected/s);
  });
});
