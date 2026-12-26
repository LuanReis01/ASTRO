import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { migrate } from "../../src/index.ts";
import { createTestDatabase, type TestDatabase } from "./database.ts";

let db: TestDatabase;
before(async () => { db = await createTestDatabase({ migrated: false }); });
after(() => db?.drop());

test("migrações em paralelo aplicam cada ficheiro uma só vez", async () => {
  const runs = await Promise.all([migrate(db.pool), migrate(db.pool), migrate(db.pool)]);
  const files = readdirSync(join(import.meta.dirname, "../../migrations"));
  assert.deepEqual(runs.flat(), files.sort());
  assert.deepEqual(await migrate(db.pool), []);
});

test("recusa uma migração já aplicada que tenha mudado", async () => {
  const dir = mkdtempSync(join(tmpdir(), "astro-mig-"));
  cpSync(join(import.meta.dirname, "../../migrations"), dir, { recursive: true });
  writeFileSync(join(dir, "0001_factos.sql"), "select 1;");
  await assert.rejects(migrate(db.pool, dir), /0001_factos\.sql/);
});

test("uma migração com erro não deixa nada a meio", async () => {
  const dir = mkdtempSync(join(tmpdir(), "astro-mig-"));
  cpSync(join(import.meta.dirname, "../../migrations"), dir, { recursive: true });
  writeFileSync(join(dir, "9999_erro.sql"), "create table memory.meia (id int); select 1/0;");
  await assert.rejects(migrate(db.pool, dir), /division by zero/);
  const { rows } = await db.pool.query("select to_regclass('memory.meia') as t");
  assert.equal(rows[0].t, null);
});
