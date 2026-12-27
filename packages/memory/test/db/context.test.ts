import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createExposure, Memory, type Source } from "../../src/index.ts";
import { createTestDatabase, type TestDatabase } from "./database.ts";

const luan: Source = { type: "user" };
let db: TestDatabase;
let memory: Memory;
before(async () => { db = await createTestDatabase(); });
beforeEach(async () => {
  await db.pool.query("truncate memory.facts, memory.exposed_sessions cascade");
  memory = new Memory({ pool: db.pool });
});
after(() => db?.drop());

test("lista só as preferências ativas, das mais recentes para as mais antigas", async () => {
  const old = await memory.remember({ content: "Gosta de respostas longas", kind: "preference", source: luan });
  await memory.remember({ content: "Quer ser tratado por tu", kind: "preference", source: luan });
  await memory.remember({ content: "Vive em Braga", source: luan });
  await memory.correct(old.fact.id, { content: "Gosta de respostas curtas", source: luan });
  assert.deepEqual((await memory.preferences()).map((f) => f.content),
    ["Gosta de respostas curtas", "Quer ser tratado por tu"]);
  assert.equal((await memory.preferences(1)).length, 1);
});

test("a pesquisa pode deixar de fora o que veio de fontes externas", async () => {
  await memory.remember({ content: "A loja do centro fecha às sete", source: { type: "external" } });
  await memory.remember({ content: "Comprou o casaco numa loja", source: luan });
  assert.equal((await memory.search("loja")).results.length, 2);
  const own = await memory.search("loja", { includeExternal: false });
  assert.deepEqual(own.results.map((r) => r.fact.content), ["Comprou o casaco numa loja"]);
});

test("uma conversa exposta continua exposta noutra instância, até ser limpa", async () => {
  const exposure = createExposure(db.pool);
  assert.equal(await exposure.isExposed("s1"), false);
  await exposure.markExposed("s1");
  await exposure.markExposed("s1");
  assert.equal(await createExposure(db.pool).isExposed("s1"), true);
  assert.equal(await exposure.isExposed("s2"), false);
  await exposure.clearExposed("s1");
  assert.equal(await exposure.isExposed("s1"), false);
});
