import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { Habits } from "../../../packages/memory/src/habits.ts";
import { createTestDatabase, type TestDatabase } from "../../../packages/memory/test/db/database.ts";
import { startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { pair, type Paired } from "../paired.ts";

const REQUEST = "Quais são as notícias do Benfica?";

describe("pedidos repetidos num OpenClaw real", { timeout: 110_000 }, () => {
  let db: TestDatabase, model: Awaited<ReturnType<typeof startFakeModel>>, gw: Gateway, app: Paired, guest: Paired;
  before(async () => {
    [db, model] = await Promise.all([createTestDatabase(), startFakeModel()]);
    gw = await startGateway({ plugin: true, memory: { databaseUrl: db.url, modelBaseUrl: model.baseUrl } });
    app = await pair(gw);
    guest = await pair(gw, { limited: true });
  });
  after(async () => { app?.close(); guest?.close(); await gw?.stop(); await model?.stop(); await db?.drop(); });

  test("ao terceiro dia o modelo recebe a proposta, uma vez, e só conta o que o dono diz", async () => {
    const habits = new Habits(db.pool, "Europe/Lisbon");
    for (const days of [1, 2]) await habits.hear(REQUEST, new Date(Date.now() - days * 86_400_000));
    await guest.say("visita", REQUEST);
    assert.equal((await db.pool.query("select 1 from memory.requests")).rowCount, 2);
    await app.say("casa", REQUEST);
    assert.match(model.lastRequest(), /Pedido que o usuário repete.*Benfica.*days\\*":3/s);
    await app.say("outra", REQUEST);
    assert.doesNotMatch(model.lastRequest(), /Pedido que o usuário repete \(/);
  });
});
