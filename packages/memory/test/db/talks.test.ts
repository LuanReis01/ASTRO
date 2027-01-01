import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { describeDoubt, Memory, Talks } from "../../src/index.ts";
import { createTestDatabase, type TestDatabase } from "./database.ts";

let db: TestDatabase;
let talks: Talks;
let memory: Memory;
before(async () => { db = await createTestDatabase(); talks = new Talks(db.pool); memory = new Memory({ pool: db.pool }); });
beforeEach(() => db.pool.query("truncate memory.facts, memory.talks, memory.doubts cascade"));
after(() => db?.drop());

const DAY = "2099-01-02";
const summaries = (some: readonly { summary: string }[]) => some.map(({ summary }) => summary);

test("acha uma conversa pelo assunto, e as últimas quando só se pergunta por elas", async () => {
  await talks.add("2099-01-01", "Comparou seguros do carro e decidiu ficar com o atual.");
  await talks.add(DAY, "Planejou a viagem a São Paulo em março.");
  assert.deepEqual(summaries(await talks.search("o que ficou decidido sobre o seguro?")), ["Comparou seguros do carro e decidiu ficar com o atual."]);
  assert.deepEqual(summaries(await talks.search("viagem a sao paulo")), ["Planejou a viagem a São Paulo em março."]);
  assert.deepEqual((await talks.search("Do que falamos ontem?")).map(({ day }) => day), [DAY, "2099-01-01"]);
  assert.deepEqual(await talks.search("impressora"), []);
});

test("quem manda esquecer não fica com o assunto num resumo", async () => {
  await talks.add(DAY, "Ele contou que a irmã Rita mudou de casa.");
  await talks.add(DAY, "Ele escolheu um aspirador.");
  await talks.forgetAbout("Ele tem uma irmã que se chama Rita");
  assert.deepEqual(summaries(await talks.list()), ["Ele escolheu um aspirador."]);
  assert.equal(await talks.forget((await talks.list())[0]!.id), true);
  assert.equal(await talks.forget("não é um número"), false);
});

test("apaga o que já tem mais de um ano", async () => {
  await talks.add("2020-01-01", "Antiga.");
  await talks.add(DAY, "Nova.");
  assert.deepEqual(summaries(await talks.list()), ["Nova."]);
});

test("uma dúvida pergunta-se uma vez, e a resposta ainda a encontra", async () => {
  const { fact } = await memory.remember({ content: "Ele mora no Porto", source: { type: "user" } });
  await talks.doubt(fact.id, "Ele mora em Braga", DAY);
  await talks.doubt(fact.id, "Ele mora em Braga", DAY);
  const asked = (await talks.open("r1"))!;
  assert.deepEqual([asked.phase, asked.known, asked.said], ["ask", "Ele mora no Porto", "Ele mora em Braga"]);
  assert.match(describeDoubt(asked), /pergunte em uma frase/);
  // O segundo modelo da mesma resposta recebe o mesmo.
  assert.equal((await talks.open("r1"))?.phase, "ask");
  const settle = (await talks.open("r2"))!;
  assert.equal(settle.phase, "settle");
  assert.match(describeDoubt(settle), new RegExp(`astro_memory_correct.*`));
  assert.ok(describeDoubt(settle).includes(fact.id));
  assert.equal((await talks.open("r2"))?.phase, "settle");
  assert.equal(await talks.open("r3"), undefined);
});

test("uma memória já corrigida ou apagada não levanta dúvidas", async () => {
  const { fact } = await memory.remember({ content: "Ele mora no Porto", source: { type: "user" } });
  await talks.doubt(fact.id, "Ele mora em Braga", DAY);
  await memory.correct(fact.id, { content: "Ele mora em Braga", source: { type: "user" } });
  assert.equal(await talks.open("r1"), undefined);
  await memory.forget(fact.id);
  assert.equal((await db.pool.query("select 1 from memory.doubts")).rowCount, 0);
});
