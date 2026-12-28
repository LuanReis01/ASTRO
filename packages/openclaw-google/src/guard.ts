import { describe, recordApproval, type ApprovalRequest } from "@astro/policy";

export const TOOLS = ["astro_calendar_list", "astro_calendar_create", "astro_mail_search", "astro_mail_read", "astro_mail_send"];

export interface GuardCall {
  readonly toolName: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly toolCallId?: string | undefined;
  readonly runId?: string | undefined;
  readonly sessionId?: string | undefined;
  readonly senderIsOwner?: boolean | undefined;
}

export interface GuardResult { block?: boolean; blockReason?: string; requireApproval?: ApprovalRequest }

export function createGuard(isExposed: (sessionId: string) => Promise<boolean>) {
  return {
    /** Corre antes de cada ferramenta. Uma exceção aqui bloqueia a chamada. */
    async before({ toolName, params, toolCallId, runId, sessionId, senderIsOwner }: GuardCall): Promise<GuardResult | undefined> {
      if (!TOOLS.includes(toolName)) return undefined;
      if (senderIsOwner !== true || toolCallId === undefined) {
        return { block: true, blockReason: "ASTRO: só o próprio usuário pode usar o calendário e o e-mail dele." };
      }
      // Enviar é de nível 2: a política pede sempre a aprovação.
      if (toolName !== "astro_calendar_create") return undefined;
      if (sessionId !== undefined && !(await isExposed(sessionId))) {
        recordApproval(runId, toolCallId);
        return undefined;
      }
      return {
        requireApproval: {
          title: "ASTRO: criar isto no calendário?",
          description: describe(params),
          severity: "warning",
          allowedDecisions: ["allow-once", "deny"],
          timeoutMs: 600_000,
          onResolution: (decision) => { if (decision === "allow-once") recordApproval(runId, toolCallId); },
        },
      };
    },
  };
}
