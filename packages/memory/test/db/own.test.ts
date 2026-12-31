import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { Memory } from "../../src/memory.ts";
import { eraseOwn, HERS, MARK, OURS, readOwn, writeCopy } from "../../src/own.ts";
import { Procedures } from "../../src/procedures.ts";
import { createTestDatabase, type TestDatabase } from "./database.ts";

describe("os dados da pessoa", () => {
  let db: TestDatabase;
  before(async () => {
    db = await createTestDatabase();
    const memory = new Memory({ pool: db.pool });
    const { fact } = await memory.remember({ content: "Mora em Setúbal", source: { type: "user" } });
    await memory.correct(fact.id, { content: "Mora em Lisboa", source: { type: "user" } });
    await memory.remember({ content: "Prefere chá", kind: "preference", source: { type: "assistant" } });
    await memory.remember({ content: "Esteve no Porto", source: { type: "user" }, validUntil: "2020-01-02" });
    await new Procedures(db.pool).save({ name: "Dossiê: compra/venda?", useWhen: "Ao comprar", steps: "1. Ver [[três]] lojas", quality: "Cabe numa página" });
    await db.pool.query("insert into memory.projects (name, key, goal) values ('Obra', 'obra', 'Cozinha nova'), ('CON', 'con', null)");
    await db.pool.query("insert into memory.project_notes (project_id, content) select id, 'O Rui\nvem terça' from memory.projects where key = 'obra'");
    await db.pool.query("insert into memory.tasks (title, project, due, status) values ('Pedir orçamento', 'obra', '2027-01-05', 'open'), ('Medir', 'Obra', null, 'done'), ('Esquecida', null, null, 'dropped')");
    for (const title of ["Aspiradores", "aspiradores"]) {
      await db.pool.query(`insert into memory.researches (title, task, minutes, session_key, status, ended_at, report)
        values ($1, 'x', 5, 's', 'done', '2026-12-30T12:00:00Z', 'Vê ![](http://mau.example/x.png) e <img src=x> por 3 < 4')`, [title]);
    }
    await db.pool.query("insert into memory.improvement_runs default values");
    await db.pool.query(`insert into memory.improvements (number, run_id, title, news, benefit, change, risk, sources, status, decided_at, asked, adjustments)
      select n, id, title, 'x', 'x', 'x', 'x', '[]', status, case when status = 'approved' then now() end, asked, words from memory.improvement_runs,
        (values (1, 'Ler as contas da clínica', 'approved', true, 'quero que leias as contas da clínica'), (2, 'Voz nova', 'approved', false, 'mas mais grave, como a do meu avô'),
          (3, 'Mapa novo', 'proposed', false, null)) as v (n, title, status, asked, words)`);
    await db.pool.query("insert into memory.improvement_handoffs (number, state, next_at) values (1, 'waiting', now())");
    await db.pool.query("insert into memory.push_key (public_key, private_key) values ('publica', 'privada')");
  });
  after(() => db.drop());

  test("cada tabela está numa das duas listas, para nenhuma nova ficar por exportar ou apagar", async () => {
    const { rows } = await db.pool.query<{ name: string }>("select table_name as name from information_schema.tables where table_schema = 'memory'");
    assert.deepEqual(rows.map(({ name }) => name).sort(), [...HERS, ...OURS].sort());
  });

  test("a cópia lê-se em qualquer editor, com ligações entre ficheiros", async () => {
    const files = await writeCopy(db.pool, "Europe/Lisbon");
    const text = (path: string) => { const found = files.find((one) => one.path === path); assert.ok(found, `${path}: ${files.map((f) => f.path).join(", ")}`); return found.text; };
    assert.ok(files.every((file) => file.text.startsWith(MARK)));
    assert.match(text("Sobre você.md"), /- \[\[Memórias\/Mora em Lisboa\|Mora em Lisboa\]\] \(dito por você, \d{4}-\d\d-\d\d\)\n- \[\[Memórias\/Esteve no Porto\|Esteve no Porto\]\] \(.*valeu até 2020-01-02\)/);
    assert.doesNotMatch(text("Sobre você.md"), /Setúbal/);
    assert.match(text("Como você gosta.md"), /Prefere chá\]\] \(deduzido da conversa/);
    assert.match(text("Projetos/Obra.md"), /Cozinha nova[\s\S]*- \[ \] Pedir orçamento \(até 2027-01-05\)\n- \[x\] Medir[\s\S]*O Rui vem terça/);
    assert.ok(text("Projetos/_CON.md"), "o Windows não aceita um ficheiro chamado CON");
    assert.match(text("Procedimentos/Dossiê compra venda.md"), /Cabe numa página/);
    assert.match(text("Pesquisas/2026-12-30 aspiradores.md"), /!\\\[\]\(http.*\\<img.*3 < 4/, "abrir o ficheiro não pode ir buscar nada à Internet");
    assert.ok(text("Pesquisas/2026-12-30 Aspiradores (2).md"), "o Windows não distingue maiúsculas");
    assert.doesNotMatch(files.map((file) => file.text).join(), /Esquecida/);
    const index = text("Memória do ASTRO.md");
    for (const { path } of files.filter(({ path }) => path !== "Memória do ASTRO.md" && !path.startsWith("Memórias/"))) assert.ok(index.includes(`[[${path.replace(/\.md$/, "")}|`), path);
    assert.deepEqual(await writeCopy(db.pool, "Europe/Lisbon"), files, "sem mudanças, a cópia é a mesma");
  });

  test("cada memória é uma nota ligada às que falam do mesmo, e o que se esquece desaparece do assunto", async () => {
    const memory = new Memory({ pool: db.pool });
    const { fact: sister } = await memory.remember({ content: "A irmã vive em Lyon [[x]] ![](http://mau.example)", source: { type: "user" } });
    await memory.remember({ content: "Vai a Lyon na Páscoa", source: { type: "user" } });
    const at = async (path: string) => (await writeCopy(db.pool, "Europe/Lisbon")).find((one) => one.path === path)?.text;
    assert.match((await at("Assuntos/Lyon.md"))!, /# Lyon\n\n- \[\[Memórias\/A irmã vive em Lyon .*\n- \[\[Memórias\/Vai a Lyon na Páscoa\|/);
    assert.match((await at("Memórias/Vai a Lyon na Páscoa.md"))!, /## Assuntos\n\n- \[\[Assuntos\/Lyon\|Lyon\]\]/);
    assert.doesNotMatch((await writeCopy(db.pool, "Europe/Lisbon")).map(({ text }) => text).join(), /!\[\]\(http/);
    await memory.forget(sister.id);
    assert.equal(await at("Assuntos/Lyon.md"), undefined);
    assert.doesNotMatch((await writeCopy(db.pool, "Europe/Lisbon")).map(({ path, text }) => path + text).join(), /irmã/);
  });

  test("uma memória enorme não impede a cópia: as mais antigas ficam só na lista", async () => {
    const memory = new Memory({ pool: db.pool });
    for (let n = 0; n < 90; n++) await memory.remember({ content: `Texto ${n} ${"palavra ".repeat(240)}`, source: { type: "user" } });
    const files = await writeCopy(db.pool, "Europe/Lisbon");
    const notes = files.filter(({ path }) => path.startsWith("Memórias/"));
    assert.ok(notes.length > 50 && notes.length < 90, String(notes.length));
    assert.match(files.find(({ path }) => path === "Sobre você.md")!.text, /\n- Texto 0 palavra/);
    assert.ok(files.reduce((sum, { text }) => sum + text.length, 0) < 1_500_000);
  });

  test("a exportação traz tudo menos o que é do ASTRO, e apagar não deixa nada", async () => {
    const all = await readOwn(db.pool);
    assert.equal(all["facts"]!.length, 4 + 1 + 90, "também a versão corrigida");
    assert.doesNotMatch(JSON.stringify(all), /privada|dedupe_key/);
    assert.deepEqual(all["improvements"]!.map((one) => (one as { words: string }).words), ["quero que leias as contas da clínica", "mas mais grave, como a do meu avô"]);
    await eraseOwn(db.pool);
    const { rows } = await db.pool.query("select title, adjustments from memory.improvements order by number");
    assert.deepEqual(rows, [{ title: "Voz nova", adjustments: null }, { title: "Mapa novo", adjustments: null }], "o que ela pediu por palavras suas também se apaga");
    assert.deepEqual(Object.values(await readOwn(db.pool)).flat(), []);
    assert.equal((await db.pool.query("select 1 from memory.embeddings")).rowCount, 0);
    assert.equal((await db.pool.query("select 1 from memory.push_key")).rowCount, 1, "os avisos continuam a chegar");
    assert.deepEqual(await writeCopy(db.pool, "Europe/Lisbon"), []);
  });
});
