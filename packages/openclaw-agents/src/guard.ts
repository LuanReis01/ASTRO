import { agentOf, describe, recordApproval, type ApprovalRequest } from "@astro/policy";
import type { Run } from "./runs.ts";

export interface GuardCall {
  readonly toolName: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly toolCallId?: string | undefined;
  readonly runId?: string | undefined;
  readonly sessionId?: string | undefined;
  readonly sessionKey?: string | undefined;
  readonly senderIsOwner?: boolean | undefined;
}

export interface GuardResult {
  block?: boolean;
  blockReason?: string;
  requireApproval?: ApprovalRequest;
}

export const RESEARCH = "astro_agent_research";
export const DOCUMENT = "astro_agent_document";
export const PAGES = "astro_document_pages";
export const PLAN = "astro_agent_plan";
export const TASKS = "astro_tasks";
export const TOOLS = [RESEARCH, DOCUMENT, PLAN, TASKS];

/** Limites de cada trabalho, para um agente às voltas não gastar o plano do dono. */
const MOST_CALLS: Readonly<Record<string, number>> = { web_search: 8, web_fetch: 12, [PAGES]: 20, [TASKS]: 12 };

const block = (reason: string): GuardResult => ({ block: true, blockReason: `ASTRO: ${reason}` });

/** Pedir um plano ou mexer na lista muda o que o dono vai fazer. Só consultar não muda nada. */
const changes = (toolName: string, params: Readonly<Record<string, unknown>>) =>
  toolName === PLAN || (toolName === TASKS && params["action"] !== "list");

export function createGuard(isExposed: (sessionId: string) => Promise<boolean>, runOf: (sessionKey: string | undefined) => Run | undefined) {
  /** O que um agente faz dentro do trabalho que lhe foi entregue. */
  const inside = ({ toolName, params, runId, toolCallId, sessionKey }: GuardCall): GuardResult | undefined => {
    const run = runOf(sessionKey);
    if (!run) return block("este agente só trabalha a pedido do ASTRO.");
    const count = (run.calls.get(toolName) ?? 0) + 1;
    run.calls.set(toolName, count);
    if (count > (MOST_CALLS[toolName] ?? 0)) return block("você chegou ao limite de consultas deste trabalho. Responda com o que já tem e diga o que faltou.");
    if (toolName === "web_fetch" && !run.seen.allows(String(params["url"]))) {
      return block("só pode abrir um endereço que apareceu em um resultado ou em uma página já lida, copiado tal e qual.");
    }
    // A autorização para mexer na lista foi dada quando o trabalho começou.
    if (toolName === TASKS && toolCallId !== undefined) recordApproval(runId, toolCallId);
    return undefined;
  };

  return {
    /** Corre antes de cada ferramenta. Uma exceção aqui bloqueia a chamada. */
    async before(call: GuardCall): Promise<GuardResult | undefined> {
      const { toolName, params, runId, toolCallId, sessionId } = call;
      if (agentOf(call.sessionKey) !== undefined) return inside(call);
      if (!TOOLS.includes(toolName)) return undefined;
      if (call.senderIsOwner !== true || toolCallId === undefined) return block("só um pedido do próprio usuário pode fazer isto.");
      if (!changes(toolName, params)) return undefined;
      if (sessionId !== undefined && !(await isExposed(sessionId))) {
        recordApproval(runId, toolCallId);
        return undefined;
      }
      return {
        requireApproval: {
          title: toolName === PLAN ? "ASTRO: planejar isto na sua lista de tarefas?" : "ASTRO: mudar a sua lista de tarefas?",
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
