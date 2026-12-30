import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { lastDone, recordApproval, undoAll } from "@astro/policy";
import { createTestDatabase, type TestDatabase } from "../../../memory/test/db/database.ts";
import { Projects } from "../../src/projects.ts";
import { Tasks } from "../../src/tasks.ts";
import { createProjectsTool, dayIn } from "../../src/tools.ts";

const ZONE = "Europe/Lisbon";
const plus = (days: number) => new Date(Date.parse(dayIn(ZONE)) + days * 86_400_000).toISOString().slice(0, 10);

describe("projetos", () => {
  let db: TestDatabase;
  let tasks: Tasks;
  let projects: Projects;
  before(async () => { db = await createTestDatabase(); tasks = new Tasks(db.pool); projects = new Projects(db.pool, ZONE); });
  beforeEach(() => db.pool.query("truncate memory.tasks, memory.projects, memory.project_notes restart identity"));
  after(() => db?.drop());

  let turn = 0;
  const run = async (params: object, approved = true): Promise<any> => {
    const runId = `r${++turn}`;
    if (approved) recordApproval(runId, "c");
    return (await createProjectsTool(projects, tasks, ZONE, { runId, assertCurrent() {} }).execute("c", params)).details;
  };
  /** Como se nada se tivesse mexido há estes dias. */
  const age = async (days: number) => {
    for (const [table, column] of [["projects", "updated_at"], ["project_notes", "created_at"], ["tasks", "updated_at"]]) {
      await db.pool.query(`update memory.${table} set ${column} = now() - make_interval(days => $1)`, [days]);
    }
  };

  test("diz em que ponto está: objetivo, diário, tarefas e o próximo passo", async () => {
    await run({ action: "save", name: "Mudança de casa", goal: "Morar na casa nova", due: plus(60) });
    await tasks.add([{ title: "Encaixotar livros", project: "mudanca de casa" }, { title: "Pedir orçamentos", project: "Mudança de casa", due: plus(5) }, { title: "Pão", project: "Casa" }]);
    await tasks.update([{ id: 1, status: "done" }]);
    await run({ action: "note", name: "mudança", note: "Contrato assinado." });
    await run({ action: "note", name: "mudança", note: "O senhorio aceitou a data." });
    const { projects: [one, ...others] } = await run({ action: "list" }, false);
    assert.deepEqual(others, []);
    assert.deepEqual([one.open_tasks, one.done_tasks, one.next_task, one.last_note.content], [1, 1, "Pedir orçamentos", "O senhorio aceitou a data."]);
    const read = await run({ action: "read", name: "MUDANCA" }, false);
    assert.deepEqual([read.goal, read.due, read.notes.map((note: any) => note.content)], ["Morar na casa nova", plus(60), ["O senhorio aceitou a data.", "Contrato assinado."]]);
    assert.deepEqual(read.notes[0].at, dayIn(ZONE));
    assert.deepEqual(read.tasks.map((task: any) => task.title), ["Pedir orçamentos"]);
  });

  test("guardar outra vez muda só o que se diz, e não cria outro", async () => {
    await run({ action: "save", name: "Guitarra", goal: "Tocar uma música", due: plus(30) });
    await run({ action: "save", name: "guitarra", status: "paused" });
    const { projects: [one, ...others] } = await run({ action: "list" }, false);
    assert.deepEqual([others.length, one.name, one.goal, one.due, one.status], [0, "Guitarra", "Tocar uma música", plus(30), "paused"]);
    assert.equal((await run({ action: "save", name: "Guitarra", due: "" })).updated.due, null);
    await run({ action: "save", name: "Guitarra", status: "done" });
    assert.deepEqual((await run({ action: "list" }, false)).projects, []);
    assert.equal((await run({ action: "list", status: "done" }, false)).projects.length, 1);
  });

  test("um nome que não chega diz quais há, e mudar precisa da autorização", async () => {
    await assert.rejects(run({ action: "read", name: "Obra" }), /Ainda não há projetos/);
    await run({ action: "save", name: "Obra da cozinha" });
    await run({ action: "save", name: "Obra da sala" });
    await assert.rejects(run({ action: "note", name: "obra", note: "x" }), /mais de um.*cozinha/);
    await assert.rejects(run({ action: "read", name: "Curso" }), /Existem: .*Obra da sala/);
    await assert.rejects(run({ action: "note", name: "obra da sala", note: " " }), /vazios/);
    await assert.rejects(run({ action: "save", name: "!!" }), /letras ou números/);
    await assert.rejects(run({ action: "save", name: "Curso", due: "2027-02-30" }), /data válida/);
    await assert.rejects(run({ action: "save", name: "Curso" }, false), /Falta a autorização/);
  });

  test("desfaz a nota, a mudança e a criação", async () => {
    await run({ action: "save", name: "Site", goal: "Publicar" });
    await run({ action: "save", name: "Site", goal: "Outra coisa", status: "paused" });
    await run({ action: "note", name: "Site", note: "Engano" });
    await undoAll(lastDone());
    assert.deepEqual((await projects.read("Site")).notes, []);
    await undoAll(lastDone());
    const { goal, status } = (await projects.read("Site")).project;
    assert.deepEqual([goal, status], ["Publicar", "active"]);
    await undoAll(lastDone());
    assert.deepEqual(await projects.list(), []);
  });

  test("de manhã só fala dos que têm o prazo perto ou estão parados, e não todos os dias", async () => {
    const today = dayIn(ZONE);
    for (const [name, days] of [["Hoje", 0], ["Amanhã", 1], ["Dois dias", 2], ["Longe", 40]] as const) await run({ action: "save", name, due: plus(days) });
    await run({ action: "save", name: "Pausa", due: today, status: "paused" });
    assert.deepEqual((await projects.due(today)).map(({ name }) => name), ["Hoje", "Amanhã"]);
    await db.pool.query("truncate memory.projects cascade");
    await run({ action: "save", name: "Parado" });
    await tasks.add([{ title: "Começar", project: "Parado" }]);
    for (const [days, told] of [[13, 0], [14, 1], [15, 0], [21, 1]] as const) {
      await age(days);
      assert.equal((await projects.due(today)).length, told, `${days} dias`);
    }
    assert.deepEqual(await projects.due(today), [{ name: "Parado", next: "Começar", quiet_days: 21 }]);
    await tasks.update([{ id: 1, notes: "Já comecei" }]);
    assert.deepEqual(await projects.due(today), []);
  });
});
