import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { createTestDatabase, type TestDatabase } from "../../../memory/test/db/database.ts";
import { arrivalsOf, MailWatches, type MailWatch } from "../../src/arrivals.ts";
import type { Mail } from "../../src/mail.ts";

const SIGNAL = AbortSignal.timeout(60_000);
const minutes = (n: number) => new Date(Date.now() + n * 60_000);

describe("avisos de e-mail", () => {
  let db: TestDatabase;
  let watches: MailWatches;
  let box: Array<{ id: string; received: Date }>;
  const queries: string[] = [];
  const read: string[] = [];
  const mail = {
    find: async (query: string) => { queries.push(query); return { ids: box.map(({ id }) => id), more: false }; },
    summary: async (id: string) => { read.push(id); return { summary: { id, from: "Ana <ana@example.com>", subject: "Oi", date: "", preview: "" }, received: box.find((one) => one.id === id)!.received }; },
  } as unknown as Mail;
  const check = async (now = new Date()) => {
    const found: string[] = [];
    for (const watch of await watches.active()) {
      const { mails } = await arrivalsOf(watch, watches, mail, SIGNAL);
      found.push(...mails.map(({ id }) => id));
      await watches.told(watch.id, mails.map(({ id }) => id), now);
    }
    return found;
  };

  before(async () => { db = await createTestDatabase(); watches = new MailWatches(db.pool); });
  beforeEach(async () => { box = []; queries.length = read.length = 0; await db.pool.query("truncate memory.mail_watches cascade"); });
  after(() => db?.drop());

  test("avisa só do que chegou depois do pedido, uma vez, e acaba", async () => {
    box = [{ id: "a1", received: minutes(-5) }];
    await watches.add({ sender: "Ana", always: false });
    assert.deepEqual(await check(), []);
    assert.equal((await watches.active()).length, 1);
    box.unshift({ id: "a2", received: minutes(0.1) });
    assert.deepEqual(await check(), ["a2"]);
    assert.deepEqual(await watches.active(), []);
    assert.deepEqual(await check(), []);
  });

  test("com sempre, continua, do mais antigo para o mais novo, sem repetir nem voltar a ler", async () => {
    await watches.add({ sender: "Ana", always: true });
    box = [{ id: "b2", received: minutes(2) }, { id: "b1", received: minutes(1) }];
    assert.deepEqual(await check(), ["b1", "b2"]);
    read.length = 0;
    box.unshift({ id: "b3", received: minutes(3) });
    assert.deepEqual(await check(), ["b3"]);
    assert.deepEqual(read, ["b3"]);
  });

  test("depois de parado muito tempo, procura desde a última vez", async () => {
    const { id } = await watches.add({ sender: "Ana", always: true });
    const last = new Date("2026-12-20T10:00:00Z");
    await db.pool.query("update memory.mail_watches set created_at = '2026-12-01', checked_at = $2 where id = $1", [id, last]);
    await check();
    assert.equal(queries[0], `from:"Ana" -from:me after:${last.getTime() / 1000 - 600 - 1}`);
  });

  test("pedir o mesmo não cria outro; parar e voltar a ligar não avisa do que chegou no meio", async () => {
    const first = await watches.add({ sender: "Ana", always: false });
    assert.deepEqual(await watches.add({ sender: "ana", always: true }), { id: first.id, isNew: false });
    const [watch] = await watches.active() as [MailWatch];
    assert.equal(watch.always, true);
    assert.equal((await watches.remove(first.id))?.sender, "Ana");
    assert.equal(await watches.remove(first.id), undefined);
    box = [{ id: "c1", received: new Date(Date.now() - 1000) }];
    assert.equal(await watches.restore(first.id), true);
    assert.deepEqual(await check(), []);
  });

  test("há um máximo", async () => {
    for (let i = 0; i < 20; i++) await watches.add({ about: `assunto ${i}`, always: false });
    await assert.rejects(watches.add({ about: "mais um", always: false }), /Já há 20/);
  });
});
