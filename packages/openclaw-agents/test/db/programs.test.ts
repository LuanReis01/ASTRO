import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { lastDone, undoAll } from "@astro/policy";
import { createTestDatabase, type TestDatabase } from "../../../memory/test/db/database.ts";
import type { Job } from "../../src/box/protocol.ts";
import { Programs } from "../../src/programs.ts";
import type { Order, Run, Runs } from "../../src/runs.ts";
import { createCodeTool } from "../../src/tools.ts";

describe("programas guardados", () => {
  let db: TestDatabase;
  let programs: Programs;
  before(async () => { db = await createTestDatabase(); programs = new Programs(db.pool); });
  beforeEach(() => db.pool.query("truncate memory.programs restart identity"));
  after(() => db?.drop());

  const orders: Order[] = [];
  const jobs: Job[] = [];
  let made: Job | undefined;
  let turn = 0;
  const use = async (params: object): Promise<any> => (await createCodeTool({
    runs: { work: async (order: Order) => { orders.push(order); return { report: "Feito.", run: { program: made } as Run }; } } as unknown as Runs,
    programs, zone: "Europe/Lisbon", workshop: async (job) => { jobs.push(job); return { ran: true, ok: true, output: "42\n", errors: "" }; },
    read: async (id) => (id === "d" ? { name: "x", unit: "página", pages: 1, from: 1, to: 1, parts: [{ type: "text", text: "| 2 | Luz |" }] } : undefined),
  }, { runId: `r${++turn}`, assertCurrent() {} }).execute("c", params)).details;

  test("escreve, volta a correr, muda e desfaz", async () => {
    made = { language: "python", code: "v1", input: "100000\n30" };
    assert.equal((await use({ action: "write", name: "Prestação da casa", task: "Calcula a prestação" })).saved, "Prestação da casa");
    assert.deepEqual(await use({ action: "list" }), { programs: [{ name: "Prestação da casa", does: "Calcula a prestação", language: "python", example_input: "100000\n30" }] });
    const ran = await use({ action: "run", name: "prestacao", input: "5", documents: ["d"] });
    assert.deepEqual([ran.program, ran.output, jobs.at(-1)], ["Prestação da casa", "42\n", { language: "python", code: "v1", input: "5", files: [{ name: "documento1.txt", text: "| 2 | Luz |" }] }]);

    made = { language: "python", code: "v2" };
    await use({ action: "write", name: "PRESTACAO DA CASA", task: "Junta os juros", documents: ["d"] });
    assert.match(orders.at(-1)!.brief, /documento1\.txt.*\| 2 \| Luz \|[\s\S]*já existe.*"code":"v1"/);
    assert.equal((await use({ action: "read", name: "prestação da casa" })).code, "v2");
    assert.equal((await programs.list()).length, 1);
    await undoAll(lastDone());
    assert.equal((await use({ action: "read", name: "prestação da casa" })).code, "v1");
  });

  test("um programa que nunca correu bem não se guarda, e o ASTRO sabe-o", async () => {
    made = undefined;
    const answer = await use({ action: "write", name: "Falhado", task: "x" });
    assert.deepEqual([answer.saved, (await programs.list()).length], [false, 0]);
    assert.match(answer.note, /Nenhum programa correu/);
  });

  test("um nome que falta ou serve a dois explica-se", async () => {
    await assert.rejects(use({ action: "run", name: "nada" }), /Ainda não há programas/);
    made = { language: "javascript", code: "x" };
    for (const name of ["Juros A", "Juros B"]) await use({ action: "write", name, task: "x" });
    await assert.rejects(use({ action: "run", name: "juros" }), /mais de um.*Juros B.*Juros A/);
    await assert.rejects(use({ action: "run", name: "luz" }), /Existem/);
    await assert.rejects(use({ action: "write", name: "?", task: "x" }), /Falta o nome/);
    await assert.rejects(use({ action: "write", name: "x", task: " " }), /Falta task/);
    await assert.rejects(use({ action: "run", name: "Juros A", documents: ["outro"] }), /não é desta conversa/);
  });
});
