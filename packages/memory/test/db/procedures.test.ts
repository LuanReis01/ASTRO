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

test("guarda, lê pelo nome sem ligar a acentos, e troca devolvendo a versão antiga", async () => {
  assert.equal(await procedures.save(report), undefined);
  assert.deepEqual(await procedures.get("relatorio  da SEMANA"), report);
  assert.deepEqual(await procedures.save({ ...report, name: "relatório da semana", steps: "1. Resumir" }), report);
  assert.deepEqual((await procedures.list()).map((p) => p.steps), ["1. Resumir"]);
  assert.equal(await procedures.forget("Relatorio da semana"), true);
  assert.equal(await procedures.forget("Relatorio da semana"), false);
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
