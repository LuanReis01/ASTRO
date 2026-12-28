import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { createTestDatabase, type TestDatabase } from "../../../memory/test/db/database.ts";
import { HomeStore } from "../../src/home.ts";
import { Watches, type NewWatch } from "../../src/watches.ts";
import { LISBON } from "../fake.ts";

const NEW: NewWatch = { label: "Fone", url: "https://loja.example/fone", wanted: "price_below", price: 250, currency: "EUR", phrase: null, sessionKey: "agent:main:a" };

describe("vigias guardadas", () => {
  let db: TestDatabase;
  let watches: Watches;
  before(async () => { db = await createTestDatabase(); watches = new Watches(db.pool); });
  beforeEach(() => db.pool.query("truncate memory.watches, memory.weather_home"));
  after(() => db?.drop());
  const hurry = () => db.pool.query("update memory.watches set next_at = now() where next_at is not null");

  test("consulta de hora em hora e termina quando acontece", async () => {
    const { id } = await watches.add(NEW, 279.99);
    assert.equal(await watches.take(), undefined);
    await hurry();
    assert.equal((await watches.take())?.id, id);
    assert.equal(await watches.take(), undefined);
    await watches.read(id, false, 260);
    assert.equal((await watches.active())[0]?.lastPrice, 260);
    assert.equal(await watches.untold(), undefined);
    await watches.read(id, true, 249);
    assert.deepEqual(await watches.active(), []);
    const news = await watches.untold();
    assert.deepEqual([news?.ended, news?.lastPrice], ["hit", 249]);
    await watches.told(id);
    assert.equal(await watches.untold(), undefined);
    assert.equal((await watches.ended(1)).length, 1);
  });

  test("uma falha não termina, três dias de falhas sim, e uma leitura boa recomeça a conta", async () => {
    const { id } = await watches.add(NEW, 279);
    await watches.failed(id);
    assert.ok((await watches.active())[0]?.failingSince);
    await watches.read(id, false, 279);
    assert.equal((await watches.active())[0]?.failingSince, null);
    await watches.failed(id);
    await db.pool.query("update memory.watches set failing_since = now() - interval '4 days'");
    await watches.failed(id);
    assert.equal((await watches.untold())?.ended, "unreadable");
  });

  test("uma vigia parada pela pessoa pode voltar, e uma que terminou não", async () => {
    const { id } = await watches.add(NEW, 279);
    await watches.remove(id);
    assert.equal(await watches.restore(id), true);
    assert.equal((await watches.active())[0]?.ended, null);
    assert.equal((await watches.take())?.id, id, "consulta logo");
    await watches.read(id, true, 200);
    assert.equal(await watches.restore(id), false);
  });

  test("termina ao fim de 90 dias", async () => {
    const { id } = await watches.add(NEW, 279);
    await db.pool.query("update memory.watches set created_at = now() - interval '91 days'");
    await watches.read(id, false, 279);
    assert.equal((await watches.untold())?.ended, "expired");
  });

  test("tirar uma vigia não avisa, e um id inventado não tira nada", async () => {
    const { id } = await watches.add(NEW, 279);
    assert.equal(await watches.remove("nada"), false);
    assert.equal(await watches.remove(id), true);
    assert.equal(await watches.untold(), undefined);
    assert.deepEqual(await watches.ended(30), []);
  });

  test("no máximo 20", async () => {
    for (let i = 0; i < 20; i++) await watches.add(NEW, undefined);
    await assert.rejects(watches.add(NEW, undefined), /Já há 20/);
  });

  test("a cidade, os avisos e o que já se avisou", async () => {
    const home = new HomeStore(db.pool);
    assert.equal(await home.setAlerts(false), false);
    await home.set(LISBON);
    await home.told("rain", new Date("2026-12-28T13:30:00Z"));
    assert.deepEqual(await home.get(), { ...LISBON, alerts: true, told: { rain: "2026-12-28T13:30:00.000Z" } });
    await home.setAlerts(false);
    await home.set(LISBON);
    assert.deepEqual([(await home.get())?.alerts, (await home.get())?.told], [false, {}]);
  });
});
