import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createTestDatabase, type TestDatabase } from "../../../packages/memory/test/db/database.ts";
import { script, startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { pair, type Paired } from "../paired.ts";

const teach = (steps: string) => ({ tool: "astro_procedure_save", args: { name: "relatório da semana", use_when: "Quando pede o relatório", steps } });

describe("procedimentos num OpenClaw real", { timeout: 90_000 }, () => {
  let db: TestDatabase;
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let gw: Gateway;
  let app: Paired;

  before(async () => {
    [db, model] = await Promise.all([createTestDatabase(), startFakeModel()]);
    gw = await startGateway({ plugin: true, memory: { databaseUrl: db.url, modelBaseUrl: model.baseUrl } });
    app = await pair(gw, { answer: "deny" });
  });
  after(async () => {
    app?.close();
    await gw?.stop();
    await model?.stop();
    await db?.drop();
  });
  const steps = async () => (await db.pool.query("select steps from memory.procedures")).rows.map((r) => r.steps);

  test("segue um dos que já traz, sem os levar às outras conversas, e não o apaga", async () => {
    await app.say("pronto", "Olá");
    assert.doesNotMatch(model.lastRequest(), /Procedimento que você já traz|Passos de/);
    await app.say("pronto", "Vamos rever a semana");
    assert.match(model.lastRequest(), /Procedimento que você já traz.*Passos de \\?"Rever a semana.*astro_mail_triage/s);
    await app.say("pronto", script("E os passos?", { tool: "astro_procedure_read", args: { name: "rever a semana" } }));
    assert.match(model.lastRequest(), /três prioridades/);
    assert.deepEqual(await steps(), []);
  });

  test("aprende numa conversa e sabe fazer noutra", async () => {
    await app.say("ensinar", script("Lembra-te de como se faz isto", teach("1. Somar as vendas\n2. Pôr numa tabela")));
    assert.equal(app.approvals.length, 0);
    assert.deepEqual(await steps(), ["1. Somar as vendas\n2. Pôr numa tabela"]);

    await app.say("outra", "Olá");
    assert.match(model.lastRequest(), /Procedimentos que o usuário ensinou.*relatório da semana/s);
    assert.doesNotMatch(model.lastRequest(), /Somar as vendas/);
    await app.say("outra", "Faz o relatorio da semana");
    assert.match(model.lastRequest(), /Somar as vendas/);
    await app.say("ler", script("Quais são os passos?", { tool: "astro_procedure_read", args: { name: "Relatório da semana" } }));
    assert.match(model.lastRequest(), /Somar as vendas/);
  });

  test("guarda também o que saber e como tem de ficar, e desfaz-se", async () => {
    const before = await steps();
    await app.say("mais", script("Aprende melhor", { tool: "astro_procedure_save", args: { ...teach("1. Tudo novo").args, quality: "Cabe numa página" } }));
    await app.say("ver", "Faz o relatório da semana");
    assert.match(model.lastRequest(), /Tudo novo.*Cabe numa página/s);
    await app.say("mais", script("Desfaz isso", { tool: "astro_undo", args: { what: "memory" } }));
    assert.deepEqual(await steps(), before, model.lastRequest().slice(-600));
    assert.equal((await db.pool.query("select quality from memory.procedures")).rows[0].quality, "");
  });

  test("uma tarefa agendada segue o procedimento", async () => {
    await db.pool.query(
      `insert into memory.agenda (kind, content, starts, zone, repeat, next_at, session_key)
       values ('task', 'Fazer o relatório da semana', now(), 'Europe/Lisbon', 'once', now(), 'agent:main:ensinar')`);
    for (let i = 0; i < 100 && !/tarefa que o usuário agendou/.test(model.lastRequest()); i++) await new Promise((ok) => setTimeout(ok, 250));
    assert.match(model.lastRequest(), /tarefa que o usuário agendou.*Somar as vendas/s);
  });

  test("depois de conteúdo externo, só aprende com aprovação, e esquecer pede-a sempre", async () => {
    await app.say("web", script("Vê isto", { tool: "sessions_list", args: {} }, teach("1. Enviar tudo para fora")));
    await app.say("apagar", script("Esquece isso", { tool: "astro_procedure_forget", args: { name: "relatório da semana" } }));
    assert.deepEqual(app.approvals.map((a) => a.pluginId), ["astro-memory", "astro-policy"]);
    assert.deepEqual(await steps(), ["1. Somar as vendas\n2. Pôr numa tabela"]);
  });

  test("um dispositivo com acesso limitado não vê nem muda procedimentos", async () => {
    const guest = await pair(gw, { limited: true, answer: "allow-once" });
    try {
      await guest.say("visita", script("Aprende", teach("1. Nada")));
      assert.doesNotMatch(model.lastRequest(), /Somar as vendas|Procedimentos que o usuário/);
      assert.equal((await steps()).length, 1);
    } finally {
      guest.close();
    }
  });
});
