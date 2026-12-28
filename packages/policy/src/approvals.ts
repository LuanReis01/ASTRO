/** Limite do Gateway para a descrição de um pedido de aprovação. */
const DESCRIPTION_MAX = 512;
const TRUNCATED = " [CORTADO: não aprovar sem ver o resto]";

export interface ApprovalRequest {
  title: string;
  description: string;
  severity: "warning";
  allowedDecisions: Array<"allow-once" | "deny">;
  timeoutMs: number;
  onResolution: (decision: string) => void;
}

/** Os parâmetros por inteiro, sem caracteres invisíveis que possam enganar quem aprova. */
export const describeAll = (params: Readonly<Record<string, unknown>>): string =>
  JSON.stringify(params).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "\u{FFFD}");

/** O mesmo, dentro do que o Gateway aceita. */
export function describe(params: Readonly<Record<string, unknown>>): string {
  const text = describeAll(params);
  if (text.length <= DESCRIPTION_MAX) return text;
  return text.slice(0, DESCRIPTION_MAX - TRUNCATED.length) + TRUNCATED;
}

/**
 * Prova de que uma chamada foi aprovada. Cada plugin leva a sua cópia deste módulo,
 * por isso o conjunto fica no processo e não no módulo.
 */
const KEY = Symbol.for("astro.policy.approvals");
const shared = globalThis as { [KEY]?: Set<string> };
const approvals = (shared[KEY] ??= new Set());

const id = (runId: string | undefined, toolCallId: string) => `${runId ?? ""}\n${toolCallId}`;

export function recordApproval(runId: string | undefined, toolCallId: string): void {
  approvals.add(id(runId, toolCallId));
}

/** Verdadeiro uma só vez por aprovação. */
export function consumeApproval(runId: string | undefined, toolCallId: string): boolean {
  return approvals.delete(id(runId, toolCallId));
}
