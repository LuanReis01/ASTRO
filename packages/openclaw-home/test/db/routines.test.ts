import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { createTestDatabase, type TestDatabase } from "../../../memory/test/db/database.ts";
import { Routines } from "../../src/routines.ts";

const steps = [{ do: "device", device: "Luz", on: false }] as const;
/** Segunda-feira. Em Lisboa, no inverno, a hora é a UTC. */
const NOW = new Date("2026-12-28T12:00Z");

describe("rotinas da casa", () => {
  let db: TestDatabase;
  let routines: Routines;
  before(async () => { db = await createTestDatabase(); routines = new Routines(db.pool, "Europe/Lisbon"); });
  beforeEach(() => db.pool.query("truncate memory.home_routines"));
  after(() => db?.drop());

  test("guarda, encontra pelo nome dito de outra maneira, substitui e apaga", async () => {
    await routines.save({ name: "Bom Dia", steps });
    assert.equal((await routines.get("bom dia!"))?.name, "Bom Dia");
    assert.deepEqual((await routines.get("bom dia"))?.nextAt, null);
    await routines.save({ name: "bom dia", steps, time: "07:30" }, NOW);
    const [only, ...others] = await routines.list();
    assert.deepEqual([only?.name, only?.time, only?.days, only?.steps, others.length], ["bom dia", "07:30", [1, 2, 3, 4, 5, 6, 7], steps, 0]);
    assert.equal(await routines.remove("Bom dia"), true);
    assert.equal(await routines.remove("Bom dia"), false);
    await assert.rejects(routines.save({ name: "x", steps, time: "25:00" }), /HH:MM/);
    await assert.rejects(routines.save({ name: "x", steps, days: [1] }), /Falta a hora/);
    await assert.rejects(routines.save({ name: " ! ", steps }), /nome/);
  });

  test("corre uma vez por hora marcada, só nos dias pedidos", async () => {
    const next = async () => (await routines.get("x"))?.nextAt?.toISOString();
    await routines.save({ name: "x", steps, time: "07:00", days: [1, 6] }, NOW);
    assert.equal(await next(), "2027-01-02T07:00:00.000Z");
    assert.deepEqual(await routines.due(NOW), []);
    const at = new Date("2027-01-02T07:00:03Z");
    assert.deepEqual((await routines.due(at)).map(({ name, late }) => [name, late]), [["x", false]]);
    assert.deepEqual(await routines.due(at), []);
    assert.equal(await next(), "2027-01-04T07:00:00.000Z");
    // Parado dois dias: diz que passou, e segue para a próxima.
    assert.deepEqual((await routines.due(new Date("2027-01-06T10:00Z"))).map(({ late }) => late), [true]);
    assert.equal(await next(), "2027-01-09T07:00:00.000Z");
  });

  test("às 7h continua a ser às 7h quando a hora muda", async () => {
    await routines.save({ name: "x", steps, time: "07:00" }, new Date("2027-03-27T12:00Z"));
    assert.equal((await routines.get("x"))?.nextAt?.toISOString(), "2027-03-28T06:00:00.000Z");
  });

  test("guarda o que falhou da última vez", async () => {
    await routines.save({ name: "x", steps });
    await routines.ran("X", ["Luz não confirmou"], NOW);
    const saved = await routines.get("x");
    assert.deepEqual([saved?.lastAt, saved?.lastFailures], [NOW, ["Luz não confirmou"]]);
  });
});
