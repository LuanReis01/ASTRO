import { ask, isFromOwner, ownerAsked, recordApproval, saidAlready, type ApprovalRequest } from "@astro/policy";
import { UNDO, type Undo } from "./undo.ts";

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

/** Prefixo das conversas em que uma tarefa agendada corre sozinha. */
export const TASK_MARK = ":subagent:astro-tarefa-";
export const isTask = (sessionKey: string | undefined): boolean => sessionKey?.includes(TASK_MARK) === true;

/** Uma tarefa corre sem ninguém a ver: só lê. */
const TASK_TOOLS: ReadonlySet<string> = new Set([
  "web_search", "astro_memory_search", "astro_agenda_list", "astro_weather", "astro_currency", "session_status", "sessions_list", "sessions_history", "sessions_search",
  "astro_tools_open",
]);

const TITLES: Readonly<Record<string, string>> = {
  astro_agenda_create: "ASTRO: marcar isto na agenda?",
  astro_agenda_cancel: "ASTRO: cancelar isto na agenda?",
};

const block = (reason: string): GuardResult => ({ block: true, blockReason: `ASTRO: ${reason}` });

export function createGuard(isExposed: (sessionId: string) => Promise<boolean>, undo?: Pick<Undo, "before">, saidIn: (sessionId: string) => readonly string[] = () => []) {
  return {
    /**
     * Corre antes de cada ferramenta. Uma tarefa marcada age mais tarde em nome dele, por isso,
     * depois de a conversa ler conteúdo externo, só se marca com a aprovação dele. Um lembrete com as
     * palavras que ele acabou de dizer marca-se logo: só o avisa a ele, e desfaz-se. O mesmo para o que ele pediu nesta volta.
     */
    async before({ toolName, params, toolCallId, runId, sessionId, sessionKey, senderIsOwner }: GuardCall): Promise<GuardResult | undefined> {
      if (isTask(sessionKey) && !TASK_TOOLS.has(toolName)) return block("uma tarefa agendada só pode consultar.");
      if (toolName === UNDO) {
        if (toolCallId === undefined || senderIsOwner !== true) return block("só um pedido do próprio usuário pode desfazer algo.");
        return undo?.before({ toolCallId, runId, sessionId });
      }
      const title = Object.hasOwn(TITLES, toolName) ? TITLES[toolName] : undefined;
      if (title === undefined) return undefined;
      if (toolCallId === undefined || !isFromOwner({ senderIsOwner, runId, toolCallId })) return block("só um pedido do próprio usuário pode mexer na agenda.");
      const hers = toolName === "astro_agenda_create" && params["kind"] === "reminder" && sessionId !== undefined && saidAlready(params["content"], saidIn(sessionId));
      const asked = ownerAsked({ sessionId, runId, ...(toolName === "astro_agenda_create" ? { texts: [params["content"]] } : { texts: [], about: params["content"] }) });
      if (hers || asked || sessionId !== undefined && !(await isExposed(sessionId))) {
        recordApproval(runId, toolCallId);
        return undefined;
      }
      return ask({ title, params, runId, toolCallId });
    },
  };
}
