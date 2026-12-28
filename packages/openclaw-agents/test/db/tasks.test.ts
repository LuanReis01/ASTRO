import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { lastDone, recordApproval, undoAll } from "@astro/policy";
import { createTestDatabase, type TestDatabase } from "../../../memory/test/db/database.ts";
import { Tasks } from "../../src/tasks.ts";
import { createTasksTool, dayIn } from "../../src/tools.ts";

describe("lista de tarefas", () => {
  let db: TestDatabase;
  let tasks: Tasks;
  before(async () => { db = await createTestDatabase(); tasks = new Tasks(db.pool); });
  beforeEach(() => db.pool.query("truncate memory.tasks restart identity"));
  after(() => db?.drop());

  const open = async () => (await tasks.list()).tasks.map((task) => task.title);

  test("ordena por prazo, e as sem prazo ficam no fim", async () => {
    await tasks.add([{ title: "Sem prazo" }, { title: "Depois", due: "2027-02-01" }, { title: "Antes", due: "2027-01-01", project: "Casa", notes: " " }]);
    assert.deepEqual(await open(), ["Antes", "Depois", "Sem prazo"]);
    assert.deepEqual((await tasks.list({ project: "casa" })).tasks, [{ id: 3, title: "Antes", project: "Casa", notes: null, due: "2027-01-01", status: "open" }]);
  });

  test("o resumo da manhã leva as de hoje e as atrasadas, e diz quantas ficaram de fora", async () => {
    await tasks.add([{ title: "Atrasada", due: "2027-01-01" }, { title: "Hoje", due: "2027-01-05", project: "Casa" }, { title: "Amanhã", due: "2027-01-06" }, { title: "Sem prazo" }]);
    assert.deepEqual(await tasks.due("2027-01-05"), {
      tasks: [{ title: "Hoje", project: "Casa", due: "2027-01-05" }, { title: "Atrasada", due: "2027-01-01", late: true }], more: 0,
    });
    await tasks.add(Array.from({ length: 10 }, (_, i) => ({ title: `Mais ${i}`, due: "2027-01-05" })));
    const full = await tasks.due("2027-01-05");
    assert.deepEqual([full.tasks.length, full.more], [10, 2]);
  });

  test("não repete uma tarefa aberta, mas aceita-a outra vez depois de concluída", async () => {
    await tasks.add([{ title: "Regar as plantas" }]);
    const again = await tasks.add([{ title: "regar as plantas " }, { title: "Regar as plantas", project: "Avó" }]);
    assert.deepEqual([again.added.length, again.existing.map((task) => task.id)], [1, [1]]);
    await tasks.update([{ id: 1, status: "done" }]);
    assert.equal((await tasks.add([{ title: "Regar as plantas" }])).added.length, 1);
    assert.equal((await tasks.list({ status: "done" })).tasks.length, 1);
  });

  test("muda só o que se pede, e tudo ou nada", async () => {
    await tasks.add([{ title: "Pintar", due: "2027-01-01", notes: "azul" }, { title: "Lixar" }]);
    assert.deepEqual(await tasks.update([{ id: 1, due: null }]), [{ id: 1, title: "Pintar", project: null, notes: "azul", due: null, status: "open" }]);
    await assert.rejects(tasks.update([{ id: 2, status: "done" }, { id: 99, status: "done" }]), /Não existe a tarefa 99/);
    await assert.rejects(tasks.update([{ id: 2, title: "PINTAR" }]), /Já existe/);
    await assert.rejects(tasks.update([{ id: 2, title: "" }]), /não pode ficar vazio/);
    await assert.rejects(tasks.update([{ id: 2 }]), /Falta dizer o que muda/);
    assert.deepEqual(await open(), ["Pintar", "Lixar"]);
  });

  test("há um limite de tarefas abertas", async () => {
    await db.pool.query("insert into memory.tasks (title) select 'T' || n from generate_series(1, 500) n");
    await assert.rejects(tasks.add([{ title: "Mais uma" }]), /mais de 500/);
    const { tasks: listed, more } = await tasks.list();
    assert.deepEqual([listed.length, more], [100, 400]);
  });

  test("a ferramenta exige a prova de autorização, confirma datas e marca atrasos", async () => {
    const tool = createTasksTool(tasks, "Europe/Lisbon", { runId: "r", assertCurrent() {} });
    const run = (params: object, approved = true) => {
      if (approved) recordApproval("r", "t");
      return tool.execute("t", params).then((result) => result.details as any);
    };
    await assert.rejects(run({ action: "add", tasks: [{ title: "x" }] }, false), /Falta a autorização/);
    await assert.rejects(run({ action: "add", tasks: [{ title: "x", due: "2027-02-30" }] }), /não é uma data válida/);
    await assert.rejects(run({ action: "add", tasks: [] }, false), /Falta a lista/);
    await run({ action: "add", tasks: [{ title: "Velha", due: "2020-01-01" }, { title: "Hoje", due: dayIn("Europe/Lisbon") }] });
    const { tasks: [old, today] } = await run({ action: "list" }, false);
    assert.deepEqual([old.late, today.late], [true, undefined]);
  });

  test("desfaz o que acrescentou e o que mudou, campo a campo", async () => {
    await tasks.add([{ title: "Pão", project: "Casa", due: "2027-01-01" }]);
    const run = (runId: string, params: object) => {
      recordApproval(runId, "c");
      return createTasksTool(tasks, "Europe/Lisbon", { runId, assertCurrent: () => {} }).execute("c", params);
    };
    await run("muda", { action: "update", tasks: [{ id: 1, title: "Pão integral", due: "" }, { id: 1, status: "done" }] });
    await run("junta", { action: "add", tasks: [{ title: "Leite" }, { title: "Ovos" }] });
    assert.deepEqual(await open(), ["Leite", "Ovos"]);
    await undoAll(lastDone());
    assert.deepEqual(await open(), []);
    await undoAll(lastDone());
    assert.deepEqual((await tasks.list()).tasks, [{ id: 1, title: "Pão", project: "Casa", notes: null, due: "2027-01-01", status: "open" }]);
  });
});
