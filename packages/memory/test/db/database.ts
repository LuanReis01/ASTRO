import { randomBytes } from "node:crypto";
import pg from "pg";
import { migrate } from "../../src/index.ts";

export interface TestDatabase {
  readonly pool: pg.Pool;
  readonly url: string;
  drop(): Promise<void>;
}

/** Cria uma base vazia num PostgreSQL real e apaga-a no fim. Falha se não houver servidor. */
export async function createTestDatabase(options: { migrated?: boolean } = {}): Promise<TestDatabase> {
  const url = process.env["ASTRO_TEST_DATABASE_URL"];
  if (!url) throw new Error("Falta ASTRO_TEST_DATABASE_URL (ver packages/memory/README.md)");
  const name = `astro_test_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query(`create database ${name}`);

  const target = new URL(url);
  target.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: target.href });
  if (options.migrated ?? true) await migrate(pool);
  return {
    pool,
    url: target.href,
    async drop() {
      await pool.end();
      // O pool dá-se por fechado antes de o servidor largar as ligações.
      const open = "select 1 from pg_stat_activity where datname = $1";
      while ((await admin.query(open, [name])).rowCount) await new Promise((ok) => setTimeout(ok, 20));
      await admin.query(`drop database ${name}`);
      await admin.end();
    },
  };
}
