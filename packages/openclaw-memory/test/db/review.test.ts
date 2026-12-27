import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { Memory } from "@astro/memory";
import { createTestDatabase, type TestDatabase } from "../../../memory/test/db/database.ts";
import { Review } from "../../src/review.ts";

let db: TestDatabase;
let memory: Memory;
const { signal } = new AbortController();
const LINE = "A minha irmã chama-se Rita e vive em Braga";
const FOUND = JSON.stringify({ facts: [{ content: "A irmã chama-se Rita", kind: "fact", quote: "minha irmã chama-se Rita" }] });

before(async () => { db = await createTestDatabase(); memory = new Memory({ pool: db.pool }); });
beforeEach(() => db.pool.query("truncate memory.facts, memory.heard, memory.reviews cascade"));
after(() => db?.drop());

const quiet = () => db.pool.query("update memory.heard set said_at = now() - interval '16 minutes'");
const waiting = async () => (await db.pool.query("select 1 from memory.heard")).rowCount;
function setup(answer: () => string = () => FOUND) {
  const asked: string[] = [];
  return { asked, review: new Review(db.pool, memory, async (_, message) => { asked.push(message); return answer(); }) };
}

test("espera pelo fim da conversa, guarda o que faltou e não pergunta outra vez", async () => {
  const { asked, review } = setup();
  await memory.remember({ content: "A irmã vive em Braga", source: { type: "user" } });
  await review.hear("s1", LINE);
  assert.equal(await review.run(signal), undefined);
  assert.equal(asked.length, 0);
  await quiet();
  const [fact] = (await review.run(signal))!;
  assert.deepEqual([fact!.content, fact!.source.type, fact!.confidence], ["A irmã chama-se Rita", "assistant", 0.7]);
  assert.deepEqual(JSON.parse(asked[0]!), { known: ["A irmã vive em Braga"], messages: [LINE] });
  assert.equal(await waiting(), 0);
  assert.equal(await review.run(signal), undefined);
  assert.equal(asked.length, 1);
});

test("não gasta pedidos com conversas sem conteúdo nem com textos colados", async () => {
  const { asked, review } = setup();
  await review.hear("s1", "Obrigado!");
  await review.hear("s1", "x".repeat(1501));
  await quiet();
  await review.run(signal);
  assert.deepEqual([asked.length, await waiting()], [0, 0]);
});

test("um facto que a pessoa mandou esquecer não volta", async () => {
  const { asked, review } = setup();
  await review.hear("s1", LINE);
  await review.drop();
  await quiet();
  await review.run(signal);
  assert.equal(asked.length, 0);
});

test("uma falha não se repete, e há um máximo por dia", async () => {
  const { asked, review } = setup(() => "não sei");
  for (let i = 0; i < 14; i++) {
    await review.hear("s1", LINE);
    await quiet();
    await review.run(signal).catch(() => {});
  }
  assert.equal(asked.length, 12);
  // O que ficou por rever espera pelo dia seguinte.
  assert.equal(await waiting(), 2);
});
