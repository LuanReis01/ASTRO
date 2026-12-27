import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { Memory, type Embedder, type Source } from "../../src/index.ts";
import { createTestDatabase, type TestDatabase } from "./database.ts";

const luan: Source = { type: "user" };

/**
 * Substituto determinístico do modelo: um eixo por conceito. Serve para testar a
 * ligação à base de dados, não a qualidade; essa mede-se com o modelo real em eval/.
 */
const CONCEPTS = [/carro|clio|autom[óo]vel|viatura/i, /médic|consulta|doutor/i, /café|bebida/i];
const vector = (text: string) => [...CONCEPTS.map((c) => (c.test(text) ? 1 : 0)), 0.1];
const fake = (id = "falso"): Embedder & { down: boolean } => ({
  id,
  down: false,
  async embed(texts) {
    if (this.down) throw new Error("modelo indisponível");
    return texts.map(vector);
  },
});

let db: TestDatabase;
before(async () => { db = await createTestDatabase(); });
beforeEach(() => db.pool.query("truncate memory.facts cascade"));
after(() => db?.drop());

const fill = async (memory: Memory, ...contents: string[]) => {
  for (const content of contents) await memory.remember({ content, source: luan });
};
const found = async (memory: Memory, query: string, limit?: number) =>
  (await memory.search(query, { limit })).results.map((r) => r.fact.content);

test("texto: encontra sem acentos, noutra flexão e com palavras a mais na pergunta", async () => {
  const memory = new Memory({ pool: db.pool });
  await fill(memory, "Tem reunião com o contabilista às terças", "Gosta de café");
  for (const q of ["reuniao", "quando são as reuniões do contabilista?", "REUNIÕES"]) {
    assert.deepEqual(await found(memory, q), ["Tem reunião com o contabilista às terças"], q);
  }
  assert.equal((await memory.search("reunião")).mode, "text");
});

test("texto: singular e plural são a mesma palavra", async () => {
  const memory = new Memory({ pool: db.pool });
  const pairs = [["pães", "pão"], ["hotéis", "hotel"], ["animais", "animal"], ["viagens", "viagem"], ["lençóis", "lençol"]];
  await fill(memory, ...pairs.map(([, singular]) => `Comprou um ${singular}`));
  for (const [plural, singular] of pairs) {
    assert.deepEqual(await found(memory, plural!), [`Comprou um ${singular}`]);
  }
});

test("texto: sem palavras em comum, ou só com pontuação, não devolve nada", async () => {
  const memory = new Memory({ pool: db.pool });
  await fill(memory, "Gosta de café");
  for (const q of ["automóvel", "", "?!", "de", "' & | ! :* <-> ("]) assert.deepEqual(await found(memory, q), [], q);
});

test("significado: encontra sem palavras em comum", async () => {
  const memory = new Memory({ pool: db.pool, embedder: fake() });
  await fill(memory, "Gosta de café", "Comprou um Clio em 2020", "Consulta no dentista em março");
  const reply = await memory.search("automóvel");
  assert.equal(reply.mode, "hybrid");
  assert.equal(reply.results[0]?.fact.content, "Comprou um Clio em 2020");
});

test("junta os dois tipos de pesquisa: acertar em ambos vale mais", async () => {
  const memory = new Memory({ pool: db.pool, embedder: fake() });
  await fill(memory, "O carro do pai é azul", "O Clio está na oficina", "A oficina fecha às seis");
  assert.equal((await found(memory, "Clio oficina"))[0], "O Clio está na oficina");
});

test("respeita o limite", async () => {
  const memory = new Memory({ pool: db.pool, embedder: fake() });
  await fill(memory, ...Array.from({ length: 8 }, (_, i) => `Carro número ${i}`));
  assert.equal((await found(memory, "carro")).length, 5);
  assert.equal((await found(memory, "carro", 2)).length, 2);
});

test("factos corrigidos e esquecidos saem dos dois tipos de pesquisa", async () => {
  const memory = new Memory({ pool: db.pool, embedder: fake() });
  const { fact } = await memory.remember({ content: "O carro é um Clio", source: luan });
  const corrected = await memory.correct(fact.id, { content: "O carro é um Polo", source: luan });
  assert.deepEqual(await found(memory, "carro clio"), ["O carro é um Polo"]);
  await memory.forget(corrected.fact.id);
  assert.deepEqual(await found(memory, "carro"), []);
  assert.equal((await db.pool.query("select 1 from memory.embeddings")).rowCount, 0);
});

test("com o modelo em baixo o facto fica guardado, a pesquisa cai para texto e depois recupera", async () => {
  const embedder = fake();
  const errors: unknown[] = [];
  const memory = new Memory({ pool: db.pool, embedder, onError: (e) => errors.push(e) });
  embedder.down = true;
  assert.equal((await memory.remember({ content: "Comprou um Clio", source: luan })).indexed, false);
  const degraded = await memory.search("clio");
  assert.deepEqual([degraded.mode, degraded.results.length], ["text", 1]);
  assert.equal(errors.length, 2);

  embedder.down = false;
  assert.equal(await memory.indexPending(), 1);
  assert.equal(await memory.indexPending(), 0);
  assert.deepEqual(await found(memory, "automóvel"), ["Comprou um Clio"]);
});

test("mudar de modelo não mistura vetores e permite reindexar tudo", async () => {
  await fill(new Memory({ pool: db.pool, embedder: fake("antigo") }), "Comprou um Clio");
  const wider: Embedder = { id: "novo", embed: async (texts) => texts.map((t) => [...vector(t), 0, 0]) };
  const memory = new Memory({ pool: db.pool, embedder: wider });
  assert.deepEqual(await found(memory, "automóvel"), []);
  assert.equal(await memory.indexPending(), 1);
  assert.deepEqual(await found(memory, "automóvel"), ["Comprou um Clio"]);
});

test("cada resultado traz a origem", async () => {
  const memory = new Memory({ pool: db.pool });
  const source: Source = { type: "external", ref: "https://example.com" };
  await memory.remember({ content: "A loja fecha ao domingo", source });
  assert.deepEqual((await memory.search("loja")).results[0]?.fact.source, source);
});

test("reordenação: os candidatos são ordenados pela resposta que dão, e só depois se corta", async () => {
  const asked: string[] = [];
  const memory = new Memory({
    pool: db.pool,
    reranker: {
      async score(query, texts) {
        asked.push(query);
        return texts.map((t) => (t.includes("certa") ? 1 : 0));
      },
    },
  });
  await fill(memory, "Reunião certa", "Reunião reunião um", "Reunião reunião dois");
  assert.deepEqual(await found(memory, "reunião", 1), ["Reunião certa"]);
  assert.deepEqual(asked, ["reunião"]);
});

test("reordenação: uma falha mantém a ordem da pesquisa e é comunicada", async () => {
  const errors: unknown[] = [];
  const plain = new Memory({ pool: db.pool });
  const memory = new Memory({
    pool: db.pool,
    reranker: { score: async () => { throw new Error("sem modelo"); } },
    onError: (error) => errors.push(error),
  });
  await fill(plain, "Reunião um", "Reunião reunião dois", "Reunião três");
  assert.deepEqual(await found(memory, "reunião", 2), await found(plain, "reunião", 2));
  assert.equal(errors.length, 1);
});
