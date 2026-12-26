import type { Pool, PoolClient } from "pg";

/** Qualquer número serve, desde que seja sempre o mesmo ("ASTR" em ASCII). */
const WRITE_LOCK = 0x41535452;

/**
 * Corre uma escrita de cada vez. Com um só utilizador o custo é nulo, e evita que
 * uma correção crie uma versão nova enquanto o mesmo facto está a ser esquecido.
 */
export async function transaction<T>(pool: Pool, work: (db: PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  let failure: Error | undefined;
  try {
    await db.query("begin");
    await db.query("select pg_advisory_xact_lock($1)", [WRITE_LOCK]);
    const result = await work(db);
    await db.query("commit");
    return result;
  } catch (error) {
    await db.query("rollback").catch((e: Error) => { failure = e; });
    throw error;
  } finally {
    // Uma ligação que nem o rollback aceitou não volta ao conjunto.
    db.release(failure);
  }
}
