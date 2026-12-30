import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { mentions, Procedures } from "../../src/index.ts";
import { createTestDatabase, type TestDatabase } from "./database.ts";

let db: TestDatabase;
let procedures: Procedures;
before(async () => { db = await createTestDatabase(); procedures = new Procedures(db.pool); });
beforeEach(() => db.pool.query("truncate memory.procedures"));
after(() => db?.drop());

const report = { name: "Relatório da semana", useWhen: "Quando pede o relatório", steps: "1. Somar\n2. Resumir" };
const nothing = { knowledge: "", quality: "", examples: "" };

test("guarda, lê pelo nome sem ligar a acentos, e troca devolvendo a versão antiga", async () => {
  assert.equal(await procedures.save(report), undefined);
  assert.deepEqual(await procedures.get("relatorio  da SEMANA"), { ...report, ...nothing });
  assert.deepEqual(await procedures.save({ ...report, name: "relatório da semana", steps: "1. Resumir" }), { ...report, ...nothing });
  assert.deepEqual((await procedures.list()).map((p) => p.steps), ["1. Resumir"]);
  assert.equal(await procedures.forget("Relatorio da semana"), true);
  assert.equal(await procedures.forget("Relatorio da semana"), false);
});

test("o que se sabe, como tem de ficar e os exemplos guardam-se, e o que não vier fica como estava", async () => {
  await procedures.save({ ...report, knowledge: "A loja fecha ao domingo", quality: "Cabe numa página" });
  await procedures.save({ ...report, steps: "1. Resumir", quality: "" });
  assert.deepEqual(await procedures.get(report.name), { ...report, steps: "1. Resumir", knowledge: "A loja fecha ao domingo", quality: "", examples: "" });
  await assert.rejects(procedures.save({ ...report, quality: "x".repeat(1001) }), /até|entre/);
});

test("recusa o que não se consegue usar", async () => {
  for (const bad of [{ name: "a" }, { name: "!!! ???" }, { name: "x".repeat(81) }, { useWhen: " " }, { steps: "" }, { steps: "x".repeat(4001) }]) {
    await assert.rejects(procedures.save({ ...report, ...bad }), JSON.stringify(bad).slice(0, 40));
  }
  for (let i = 0; i < 50; i++) await procedures.save({ ...report, name: `passo ${i}` });
  await assert.rejects(procedures.save(report), /Já há 50/);
  await procedures.save({ ...report, name: "passo 1" });
});

test("reconhece o nome inteiro na mensagem", () => {
  assert.equal(mentions("Faz o RELATORIO da semana, por favor.", report.name), true);
  assert.equal(mentions("Faz o relatório da semanada", report.name), false);
});
