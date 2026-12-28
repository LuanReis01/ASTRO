import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { createTestDatabase, type TestDatabase } from "../../../memory/test/db/database.ts";
import { Desk } from "../../src/store.ts";

const ITEM = { id: "abcdef01", from: "Ana", subject: "Jantar", why: "Quer a hora" };
const at = (time: string, day = "2027-07-01") => new Date(`${day}T${time}:00+01:00`);

describe("triagem guardada", () => {
  let db: TestDatabase;
  let desk: Desk;
  before(async () => { db = await createTestDatabase(); desk = new Desk(db.pool, "Europe/Lisbon"); });
  beforeEach(() => db.pool.query("truncate memory.mail_triage, memory.google_desk"));
  after(() => db?.drop());

  test("corre uma vez por manhã, na hora local", async () => {
    assert.equal(await desk.claimTriage(at("06:29")), undefined);
    assert.equal(await desk.claimTriage(at("12:00")), undefined);
    assert.equal(await desk.claimTriage(at("06:30")), "2027-07-01");
    assert.equal(await desk.claimTriage(at("06:31")), undefined);
    await desk.saveTriage("2027-07-01", []);
    assert.equal(await desk.claimTriage(at("09:00")), undefined);
    assert.equal(await desk.claimTriage(at("07:00", "2027-07-02")), "2027-07-02");
  });

  test("uma falha repete-se três vezes, com espera", async () => {
    for (const time of ["07:00", "07:20", "07:40"]) assert.ok(await desk.claimTriage(at(time)), time);
    assert.equal(await desk.claimTriage(at("08:30")), undefined);
  });

  test("conta-se uma vez, na última conversa, e só no próprio dia", async () => {
    await desk.claimTriage(at("07:00"));
    await desk.saveTriage("2027-07-01", [ITEM]);
    assert.equal(await desk.unposted(at("07:01")), undefined, "ainda não há conversa");
    await desk.follow("agent:main:a");
    await desk.follow("agent:main:b");
    assert.deepEqual(await desk.unposted(at("07:01")), { day: "2027-07-01", items: [ITEM], sessionKey: "agent:main:b" });
    assert.equal(await desk.unposted(at("07:01", "2027-07-02")), undefined);
    await desk.posted("2027-07-01");
    assert.equal(await desk.unposted(at("07:02")), undefined);

    assert.deepEqual(await desk.unmentioned("r1", at("08:00")), [ITEM]);
    assert.deepEqual(await desk.unmentioned("r1", at("08:00")), [ITEM], "a mesma resposta, recomeçada");
    assert.equal(await desk.unmentioned("r2", at("08:01")), undefined);
    assert.deepEqual(await desk.today(at("20:00")), [ITEM]);
  });

  test("avisa uma vez de cada compromisso, e outra se mudar de hora", async () => {
    const start = new Date(Date.now() + 60_000);
    assert.equal(await desk.claimEvent("a", start), true);
    assert.equal(await desk.claimEvent("a", start), false);
    assert.equal(await desk.claimEvent("a", new Date(start.getTime() + 60_000)), true);
  });

  test("sem nada que precise dele, não se diz nada, e o que é antigo apaga-se", async () => {
    await desk.follow("agent:main:a");
    await desk.claimTriage(at("07:00"));
    await desk.saveTriage("2027-07-01", []);
    assert.equal(await desk.unposted(at("07:01")), undefined);
    assert.equal(await desk.unmentioned("r1", at("07:01")), undefined);
    await desk.claimTriage(at("07:00", "2027-07-03"));
    await desk.saveTriage("2027-07-03", []);
    assert.equal((await db.pool.query("select 1 from memory.mail_triage")).rowCount, 1);
  });
});
