import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createBudget, dayIn } from "../src/budget.ts";

const shelf = () => {
  const saved = new Map<string, number>();
  return { saved, lookup: async (day: string) => saved.get(day), register: async (day: string, used: number) => { saved.set(day, used); } };
};
const lisbon = dayIn("Europe/Lisbon");

describe("limite diário das perguntas que passam sozinhas para o Pro", () => {
  test("acaba ao fim das perguntas do dia e recomeça à meia-noite da pessoa", async () => {
    let time = Date.parse("2026-07-10T20:00:00Z");
    const budget = createBudget(2, shelf(), lisbon, () => time);
    assert.deepEqual([await budget.take(), await budget.take(), await budget.take()], [true, true, false]);
    assert.deepEqual(budget.used(), { used: 2, limit: 2 });
    time = Date.parse("2026-07-10T22:59:00Z");
    assert.equal(await budget.take(), false);
    // Em julho, a meia-noite de Lisboa é às 23h de Londres sem hora de verão.
    time = Date.parse("2026-07-10T23:01:00Z");
    assert.deepEqual(budget.used(), { used: 0, limit: 2 });
    assert.equal(await budget.take(), true);
  });

  test("reiniciar não dá perguntas novas", async () => {
    const kept = shelf();
    const now = () => Date.parse("2026-07-10T12:00:00Z");
    await createBudget(2, kept, lisbon, now).take();
    const again = createBudget(2, kept, lisbon, now);
    await again.load();
    assert.deepEqual(again.used(), { used: 1, limit: 2 });
    assert.deepEqual([await again.take(), await again.take()], [true, false]);
  });

  test("duas perguntas ao mesmo tempo, a seguir a reiniciar, contam as duas", async () => {
    const kept = shelf();
    kept.saved.set("2026-07-10", 1);
    const budget = createBudget(2, kept, lisbon, () => Date.parse("2026-07-10T12:00:00Z"));
    assert.deepEqual((await Promise.all([budget.take(), budget.take()])).sort(), [false, true]);
  });

  test("se a conta não se conseguir guardar, o limite continua a valer", async () => {
    const broken = { lookup: async () => { throw new Error("x"); }, register: async () => { throw new Error("x"); } };
    const budget = createBudget(1, broken, lisbon);
    assert.deepEqual([await budget.take(), await budget.take()], [true, false]);
  });
});
