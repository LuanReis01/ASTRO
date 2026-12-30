import { noteOutside } from "@astro/policy";
import type { Pool } from "pg";

/** Regista as conversas que já leram conteúdo externo, onde o agente pode estar a ser manipulado. */
export function createExposure(pool: Pool) {
  return {
    async markExposed(sessionId: string): Promise<void> {
      noteOutside(sessionId);
      await pool.query("insert into memory.exposed_sessions (session_id) values ($1) on conflict do nothing", [sessionId]);
    },
    async isExposed(sessionId: string): Promise<boolean> {
      return (await pool.query("select 1 from memory.exposed_sessions where session_id = $1", [sessionId])).rowCount !== 0;
    },
    /** Para quando a conversa recomeça sem o contexto anterior. */
    async clearExposed(sessionId: string): Promise<void> {
      await pool.query("delete from memory.exposed_sessions where session_id = $1", [sessionId]);
    },
  };
}
