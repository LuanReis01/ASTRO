import { ask, isFromOwner, ownerAsked, recordApproval, type ApprovalRequest } from "@astro/policy";

export const TOOLS = ["astro_calendar_list", "astro_calendar_create", "astro_calendar_change", "astro_mail_search", "astro_mail_read", "astro_mail_send", "astro_mail_triage", "astro_mail_watch"];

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
      if (toolCallId === undefined || !isFromOwner({ senderIsOwner, runId, toolCallId })) {
        return { block: true, blockReason: "ASTRO: só o próprio usuário pode usar o calendário e o e-mail dele." };
      }
      // Enviar, e mudar ou cancelar um compromisso, são de nível 2: a política pede sempre a aprovação.
      if (toolName !== "astro_calendar_create" && toolName !== "astro_mail_watch") return undefined;
      // Ligar um aviso só faz barulho, e desfaz-se. Um e-mail não pode é calar um que a pessoa pediu.
      const isStop = toolName === "astro_mail_watch" && params["action"] === "remove";
      if (toolName === "astro_mail_watch" && !isStop) return undefined;
      const texts = isStop ? [] : ["title", "location", "notes"].flatMap((name) => params[name] || []);
      if (ownerAsked({ sessionId, runId, texts }) || sessionId !== undefined && !(await isExposed(sessionId))) {
        recordApproval(runId, toolCallId);
        return undefined;
      }
      return ask({ title: isStop ? "ASTRO: parar de avisar destes e-mails?" : "ASTRO: criar isto no calendário?", params, runId, toolCallId });
    },
  };
}
