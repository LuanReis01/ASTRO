import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createTestDatabase, type TestDatabase } from "../../../memory/test/db/database.ts";
import { Diary } from "../../src/diary.ts";

describe("o diário guardado", () => {
  let db: TestDatabase;
  let diary: Diary;
  before(async () => { db = await createTestDatabase(); diary = new Diary(db.pool, "Europe/Lisbon"); });
  after(() => db?.drop());

  test("hoje, ontem e a noite são os do fuso da pessoa", async () => {
    // Em Lisboa, no verão, é mais uma hora do que em UTC.
    for (const [at, what] of [["2026-07-09T22:30Z", "antes"], ["2026-07-10T12:00Z", "tarde"], ["2026-07-10T21:30Z", "deitar"], ["2026-07-10T23:30Z", "madrugada"], ["2026-07-11T08:00Z", "manhã"]]) {
      await db.pool.query("insert into memory.diary (at, kind, what) values ($1, 'action', $2)", [at, what]);
    }
    const names = async (period: "today" | "yesterday" | "night", now: string) => (await diary.read(period, new Date(now))).map(({ what }) => what);
    const morning = "2026-07-11T09:00Z";
    assert.deepEqual(await names("today", morning), ["madrugada", "manhã"]);
    assert.deepEqual(await names("yesterday", morning), ["tarde", "deitar"]);
    assert.deepEqual(await names("night", morning), ["deitar", "madrugada", "manhã"]);
    assert.deepEqual(await names("night", "2026-07-10T22:00Z"), ["deitar"], "já depois das 22h, é a noite que começou");
    assert.equal((await diary.read("today", new Date(morning)))[0]?.clock, "00:30");
  });

  test("o que passou de 90 dias sai quando se escreve de novo", async () => {
    await db.pool.query("truncate memory.diary");
    await db.pool.query("insert into memory.diary (at, kind, what) values (now() - interval '91 days', 'action', 'velho')");
    await diary.note({ kind: "action", what: `  mover  a\n${"x".repeat(400)}` });
    await diary.note({ kind: "notice", what: " " });
    const { rows } = await db.pool.query<{ what: string }>("select what from memory.diary");
    assert.deepEqual(rows.map(({ what }) => [what.length, what.slice(0, 7)]), [[300, "mover a"]]);
  });
});
