import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Pool } from "pg";
import { transaction } from "./transaction.ts";

const DIR = join(import.meta.dirname, "../migrations");

/** Aplica as migrações em falta, todas ou nenhuma, e devolve os nomes das que aplicou. */
export function migrate(pool: Pool, dir: string = DIR): Promise<string[]> {
  return transaction(pool, async (db) => {
    await db.query("create schema if not exists memory");
    await db.query(
      `create table if not exists memory.migrations (
         name text primary key, sha256 text not null, applied_at timestamptz not null default now())`,
    );
    const { rows } = await db.query<{ name: string; sha256: string }>("select name, sha256 from memory.migrations");
    const known = new Map(rows.map((r) => [r.name, r.sha256]));

    const applied: string[] = [];
    for (const name of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      const sql = readFileSync(join(dir, name), "utf8");
      const sha256 = createHash("sha256").update(sql).digest("hex");
      const previous = known.get(name);
      if (previous === sha256) continue;
      if (previous !== undefined) throw new Error(`A migração ${name} mudou depois de ter sido aplicada.`);
      await db.query(sql);
      await db.query("insert into memory.migrations (name, sha256) values ($1, $2)", [name, sha256]);
      applied.push(name);
    }
    return applied;
  });
}
