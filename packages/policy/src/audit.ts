import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

/** Sem parâmetros da chamada: podem conter dados pessoais ou segredos. */
export interface AuditEntry {
  readonly tool: string;
  readonly action?: string | undefined;
  /** O agente especializado que chamou a ferramenta. */
  readonly agent?: string | undefined;
  readonly level: 1 | 2 | 3 | null;
  readonly outcome: string;
  readonly reason?: string | undefined;
  readonly runId?: string | undefined;
  readonly toolCallId?: string | undefined;
}

/** Lança em caso de falha, para que quem chama possa recusar a ação. */
export function appendAudit(path: string, entry: AuditEntry, now: Date = new Date()): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  appendFileSync(path, `${JSON.stringify({ at: now.toISOString(), ...entry })}\n`, { mode: 0o600 });
}
