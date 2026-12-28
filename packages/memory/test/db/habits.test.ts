import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { Habits } from "../../src/habits.ts";
import { createTestDatabase, type TestDatabase } from "./database.ts";

let db: TestDatabase;
let habits: Habits;
before(async () => { db = await createTestDatabase(); habits = new Habits(db.pool, "Europe/Lisbon"); });
beforeEach(() => db.pool.query("truncate memory.requests, memory.habit_offers"));
after(() => db?.drop());

const at = (day: number, time: string) => new Date(`2026-07-${String(day).padStart(2, "0")}T${time}:00+01:00`);

test("com três dias propõe, com a hora do costume e os pedidos que vêm juntos", async () => {
  for (const [day, time, next] of [[6, "23:50", "23:52"], [7, "23:55", "23:57"]] as const) {
    await habits.hear("Apaga a luz", at(day, time));
    await habits.hear("Desliga a tomada", at(day, next));
  }
  await habits.hear("Apaga a luz", at(7, "10:00"));
  assert.equal(await habits.offer("r1", at(8, "12:00")), undefined, "dois dias ainda não é hábito");
  await db.pool.query("delete from memory.requests where said_at = $1", [at(7, "10:00")]);
  await habits.hear("ASTRO, apague a luz", at(9, "00:05"));
  await habits.hear("Desliga a tomada", at(9, "00:06"));
  const now = at(9, "12:00");
  const habit = await habits.offer("r2", now);
  assert.deepEqual(habit, { requests: ["ASTRO, apague a luz", "Desliga a tomada"], days: 3, weekdays: ["Mon", "Tue", "Thu"], around: "23:55" });
  assert.deepEqual(await habits.offer("r2", now), habit, "a mesma resposta, preparada outra vez");
  assert.equal(await habits.offer("r3", now), undefined);
  assert.equal(await habits.offer("r4", at(10, "12:00")), undefined, "não insiste, nem no pedido que veio junto");
});

test("sem hora certa não inventa uma, e propõe uma coisa por dia", async () => {
  for (const [day, time] of [[6, "08:00"], [7, "13:00"], [8, "19:00"]] as const) {
    await habits.hear("Quais são as notícias do Benfica?", at(day, time));
    await habits.hear("Põe o volume a 30", at(day, "21:00"));
  }
  const first = await habits.offer("r1", at(8, "22:00"));
  assert.equal(first?.requests.length, 1);
  assert.equal(await habits.offer("r2", at(8, "22:01")), undefined);
  const second = await habits.offer("r3", at(9, "09:00"));
  assert.notDeepEqual(second?.requests, first?.requests);
  assert.deepEqual([first, second].map((one) => one?.around).sort(), ["21:00", undefined]);
});

test("esquece o que tem mais de quatro semanas e o que a pessoa mandou esquecer", async () => {
  for (const day of [1, 2, 3]) await habits.hear("Apaga a luz", at(day, "23:00"));
  assert.equal(await habits.offer("r1", new Date("2026-08-05T12:00:00Z")), undefined);
  assert.equal((await db.pool.query("select 1 from memory.requests")).rowCount, 0);
  await habits.hear("Apaga a luz", at(3, "23:00"));
  await habits.drop();
  assert.equal((await db.pool.query("select 1 from memory.requests")).rowCount, 0);
});
