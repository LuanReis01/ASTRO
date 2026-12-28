import { normalize } from "@astro/openclaw-agents/links";
import { describe, recordApproval, type ApprovalRequest } from "@astro/policy";
import { WATCH } from "./tools.ts";

export interface GuardCall {
  readonly toolName: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly toolCallId?: string | undefined;
  readonly runId?: string | undefined;
  readonly sessionId?: string | undefined;
  readonly sessionKey?: string | undefined;
  readonly senderIsOwner?: boolean | undefined;
}
export interface GuardResult { block?: boolean; blockReason?: string; requireApproval?: ApprovalRequest }

const block = (reason: string): GuardResult => ({ block: true, blockReason: `ASTRO: ${reason}` });

/**
 * Um endereço composto pelo modelo podia levar dados da memória para fora. Sem perguntar, só se vigia
 * um que a própria pessoa escreveu, numa conversa que não leu conteúdo externo. O resto mostra-se antes.
 */
export function createGuard(isExposed: (sessionId: string) => Promise<boolean>, linksOf: (sessionKey: string) => readonly string[]) {
  return async ({ toolName, params, toolCallId, runId, sessionId, sessionKey, senderIsOwner }: GuardCall): Promise<GuardResult | undefined> => {
    if (toolName !== WATCH || params["action"] === "list") return undefined;
    if (senderIsOwner !== true || toolCallId === undefined || sessionKey === undefined) return block("só um pedido do próprio usuário pode mexer nas vigias.");
    const adding = params["action"] !== "remove";
    const link = normalize(String(params["url"]));
    const known = !adding || link !== undefined && linksOf(sessionKey).includes(link);
    if (known && sessionId !== undefined && !(await isExposed(sessionId))) {
      recordApproval(runId, toolCallId);
      return undefined;
    }
    return {
      requireApproval: {
        title: adding ? "ASTRO: vigiar esta página?" : "ASTRO: parar de vigiar isto?",
        description: describe(params),
        severity: "warning",
        allowedDecisions: ["allow-once", "deny"],
        timeoutMs: 600_000,
        onResolution: (decision) => { if (decision === "allow-once") recordApproval(runId, toolCallId); },
      },
    };
  };
}
