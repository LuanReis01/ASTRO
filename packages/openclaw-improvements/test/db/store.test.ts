import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { recordApproval } from "@astro/policy";
import { createTestDatabase, type TestDatabase } from "../../../memory/test/db/database.ts";
import type { Proposal } from "../../src/research.ts";
import { Improvements } from "../../src/store.ts";
import { alertOf, bodyOf } from "../../src/tell.ts";
import { createTool } from "../../src/tools.ts";

const LISBON = "Europe/Lisbon";
const proposal = (title: string): Proposal =>
  ({ title, news: "Novo.", benefit: "Bom.", change: "Mudar.", risk: "Pouco.", sources: ["https://exemplo.org/"] });
/** Segunda-feira, no inverno: a hora de Lisboa é a de UTC. */
const MONDAY = new Date("2026-12-28T09:00Z");

describe("propostas de melhoria", () => {
  let db: TestDatabase;
  let store: Improvements;
  before(async () => { db = await createTestDatabase(); });
  beforeEach(async () => {
    await db.pool.query("truncate memory.improvement_plan, memory.improvement_runs cascade");
    store = new Improvements(db.pool, LISBON);
  });
  after(() => db?.drop());

  const nextAt = async () => (await db.pool.query("select next_at from memory.improvement_plan")).rows[0].next_at.toISOString().slice(0, 16);
  const at = (iso: string) => new Date(`${iso}Z`);

  test("a primeira pesquisa é às 10h seguintes, e reiniciar não a muda", async () => {
    await store.prepare(MONDAY);
    assert.equal(await nextAt(), "2026-12-28T10:00");
    await new Improvements(db.pool, LISBON).prepare(at("2027-01-05T12:00"));
    assert.equal(await nextAt(), "2026-12-28T10:00");
    await db.pool.query("truncate memory.improvement_plan");
    await new Improvements(db.pool, LISBON).prepare(at("2026-12-28T10:00"));
    assert.equal(await nextAt(), "2026-12-29T10:00");
  });

  test("depois, é aos domingos às 10h locais", async () => {
    await store.prepare(MONDAY);
    for (const [now, next] of [
      ["2026-12-28T10:05", "2027-01-03T10:00"], ["2027-01-03T10:00", "2027-01-10T10:00"], ["2027-01-03T09:59", "2027-01-03T10:00"],
      // No verão, Lisboa está uma hora à frente de UTC.
      ["2027-07-01T12:00", "2027-07-04T09:00"],
    ] as const) {
      await store.finish([], "nada", at(now));
      assert.equal(await nextAt(), next, now);
    }
  });

  test("uma pesquisa de cada vez, e à terceira falha diz que não conseguiu", async () => {
    await store.prepare(MONDAY);
    assert.equal(await store.claim(MONDAY), undefined);
    const [a, b] = await Promise.all([store.claim(at("2026-12-28T10:00")), store.claim(at("2026-12-28T10:00"))]);
    assert.deepEqual([a, b].filter(Boolean), [1]);
    await store.fail(1, at("2026-12-28T10:00"));
    assert.equal(await store.claim(at("2026-12-28T10:10")), 2);
    await store.fail(2, at("2026-12-28T10:10"));
    assert.equal(await store.claim(at("2026-12-28T12:00")), undefined);
    assert.equal(await store.claim(at("2026-12-28T15:10")), 3);
    await store.fail(3, at("2026-12-28T15:10"));
    assert.equal(await nextAt(), "2027-01-03T10:00");
    assert.match(bodyOf((await store.untold())!), /não consegui/);
  });

  test("pedir uma pesquisa adianta-a, até três vezes por dia, mesmo antes de haver uma marcada", async () => {
    for (const expected of [true, true, true, false]) assert.equal(await store.request("agent:main:a", MONDAY), expected);
    assert.equal(await store.claim(MONDAY), 1);
    assert.equal(await store.request("agent:main:a", at("2026-12-29T09:00")), true);
  });

  test("conta as novidades na última conversa, uma vez, e só depois espera a resposta", async () => {
    await store.prepare(MONDAY);
    await store.finish([proposal("Voz"), proposal("Casa")], undefined);
    assert.equal((await store.untold())!.sessionKey, null);
    await store.follow("agent:main:a");
    const news = (await store.untold())!;
    assert.equal(news.sessionKey, "agent:main:a");
    const body = bodyOf(news);
    assert.match(body, /2 melhorias.*\*\*1\. Voz\*\*.*https:\/\/exemplo\.org\/.*\*\*2\. Casa\*\*.*Nada muda no ASTRO sem o seu sim/s);
    assert.equal(alertOf(news, "agent:main:a")?.text, "Voz; Casa");
    assert.deepEqual(await store.waiting(), []);
    await store.told(news.id);
    assert.equal(await store.untold(), undefined);
    assert.deepEqual(await store.waiting(), [1, 2]);
  });

  test("guardar é tudo ou nada", async () => {
    await store.prepare(MONDAY);
    await assert.rejects(store.finish([proposal("Voz"), proposal("voz")], undefined, MONDAY));
    assert.deepEqual(await store.titles(), []);
    assert.equal(await store.untold(), undefined);
    assert.equal(await nextAt(), "2026-12-28T10:00");
  });

  test("aprovar exige a autorização da pessoa e o título certo; recusar não", async () => {
    await store.prepare(MONDAY);
    await store.finish([proposal("Voz"), proposal("Casa")], undefined);
    const tool = createTool(store, { sessionKey: "agent:main:a", runId: "r", assertCurrent: () => {} });
    const approve = { action: "approve", number: 1, title: "Voz", adjustments: " só no PC " };
    await assert.rejects(tool.execute("c", approve), /Falta a autorização/);
    recordApproval("r", "c");
    await assert.rejects(tool.execute("c", { ...approve, title: "Casa" }), /título não corresponde/);
    // A autorização foi gasta na tentativa errada.
    await assert.rejects(tool.execute("c", approve), /Falta a autorização/);
    assert.ok((await store.open()).every((p) => p.status === "proposed"));
    recordApproval("r", "c");
    await tool.execute("c", approve);
    await tool.execute("d", { action: "reject", number: 2, title: "Casa" });
    assert.deepEqual((await store.open()).map((p) => [p.number, p.status, p.adjustments]), [[1, "approved", "só no PC"]]);
    // Uma recusada conta como conhecida, para não voltar a ser proposta.
    assert.deepEqual(await store.titles(), ["Voz", "Casa"]);
    await assert.rejects(tool.execute("e", { action: "apagar" }), /desconhecida/);
  });
});
