import { agentOf, ask, isFromOwner, ownerAsked, recordApproval, type ApprovalRequest } from "@astro/policy";
import { MOST_IN_ALL } from "./ahead.ts";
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
export const DEBATE = "astro_agent_debate";
export const PAGES = "astro_document_pages";
/** Pesquisa e abre páginas de uma só vez. Só o agente de pesquisa a tem. */
export const READ = "astro_web_read";
export const PLAN = "astro_agent_plan";
export const TASKS = "astro_tasks";
export const PROJECTS = "astro_projects";
export const LONG = "astro_long";
export const CODE = "astro_code";
/** Prova um programa na oficina. Só o agente de programação a tem. */
export const RUN = "astro_code_run";
export const TOOLS = [RESEARCH, LONG, DOCUMENT, DEBATE, PLAN, TASKS, PROJECTS, CODE];

/** Limites de cada trabalho, para um agente às voltas não gastar o plano do dono. */
const MOST_CALLS: Readonly<Record<string, number>> = { web_search: MOST_IN_ALL.web_search, [READ]: 8, [PAGES]: 20, [TASKS]: 12, [RUN]: 10 };

const block = (reason: string): GuardResult => ({ block: true, blockReason: `ASTRO: ${reason}` });

/** Pedir um plano, mexer na lista ou num projeto muda o que o dono vai fazer. Só consultar não muda nada. */
const changes = (toolName: string, params: Readonly<Record<string, unknown>>) =>
  toolName === PLAN || (toolName === TASKS && params["action"] !== "list") || (toolName === PROJECTS && params["action"] !== "list" && params["action"] !== "read");

/** O que se escreve na lista ou no projeto. Pedir um plano entrega o pedido a um agente, e esse pergunta-se sempre. */
const textsOf = (toolName: string, params: Readonly<Record<string, unknown>>): readonly unknown[] | undefined => {
  if (toolName === PROJECTS) return ["name", "goal", "note"].flatMap((name) => params[name] ?? []);
  if (toolName !== TASKS || !Array.isArray(params["tasks"])) return undefined;
  return params["tasks"].flatMap((task: Record<string, unknown> | null) => ["title", "notes", "project"].flatMap((name) => task?.[name] || []));
};

export function createGuard(isExposed: (sessionId: string) => Promise<boolean>, runOf: (sessionKey: string | undefined) => Run | undefined) {
  /** O que um agente faz dentro do trabalho que lhe foi entregue. */
  const inside = ({ toolName, runId, toolCallId, sessionKey }: GuardCall): GuardResult | undefined => {
    const run = runOf(sessionKey);
    if (!run) return block("este agente só trabalha a pedido do ASTRO.");
    if (run.offline) return block("nesta etapa não use ferramentas. Responda com o que recebeu.");
    const count = (run.calls.get(toolName) ?? 0) + 1;
    if (count > (MOST_CALLS[toolName] ?? 0) || ++run.turns > (run.most ?? Infinity)) return block("você chegou ao limite de consultas deste trabalho. Responda com o que já tem e diga o que faltou.");
    // Só conta o que se fez, e não o que se recusou.
    run.calls.set(toolName, count);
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
      if (toolCallId === undefined || !isFromOwner(call)) return block("só um pedido do próprio usuário pode fazer isto.");
      if (!changes(toolName, params)) return undefined;
      const texts = textsOf(toolName, params);
      if (texts && ownerAsked({ sessionId, runId, texts }) || sessionId !== undefined && !(await isExposed(sessionId))) {
        recordApproval(runId, toolCallId);
        return undefined;
      }
      return ask({ title: toolName === PLAN ? "ASTRO: planejar isto na sua lista de tarefas?" : toolName === PROJECTS ? "ASTRO: mudar este projeto?" : "ASTRO: mudar a sua lista de tarefas?", params, runId, toolCallId });
    },
  };
}
