import { describe, recordApproval, type ApprovalRequest } from "@astro/policy";

/** Conversas que já leram conteúdo externo. */
export interface Exposure {
  markExposed(sessionId: string): Promise<void>;
  isExposed(sessionId: string): Promise<boolean>;
  clearExposed(sessionId: string): Promise<void>;
}

export interface GuardCall {
  readonly toolName: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly toolCallId?: string | undefined;
  readonly runId?: string | undefined;
  readonly sessionId?: string | undefined;
  readonly senderIsOwner?: boolean | undefined;
}

export interface GuardResult {
  block?: boolean;
  blockReason?: string;
  requireApproval?: ApprovalRequest;
}

/** Só devolvem estado do próprio ASTRO. Qualquer outra ferramenta conta como conteúdo externo. */
const CLEAN_TOOLS: ReadonlySet<string> = new Set([
  "astro_memory_search", "astro_memory_save", "astro_memory_correct", "astro_memory_forget",
  "astro_procedure_read", "astro_procedure_save", "astro_procedure_forget",
  "astro_agenda_create", "astro_agenda_list", "astro_agenda_cancel",
  // Quando o calendário traz texto de outras pessoas, é o próprio plugin do Google que regista a leitura.
  "astro_calendar_list", "astro_calendar_create", "astro_mail_send",
  // Só devolvem o estado das lâmpadas e os nomes que o dono lhes deu.
  "astro_home_list", "astro_home_set", "astro_home_sync", "astro_home_say", "astro_home_alexa", "astro_home_routine",
  // O agente de tarefas só vê o pedido e a lista. O de pesquisa lê páginas, por isso não está aqui.
  "astro_tasks", "astro_agent_plan",
  // Da previsão saem números e o nome da cidade; de uma página vigiada, só o preço e se há em estoque.
  "astro_weather", "astro_watch",
  // Listar e ler ficheiros regista-se no próprio plugin do PC.
  "astro_pc",
  "session_status", "get_goal", "create_goal", "update_goal", "progress_card", "ask_user",
]);

const block = (reason: string): GuardResult => ({ block: true, blockReason: `ASTRO: ${reason}` });

export function createGuard(exposure: Exposure) {
  return {
    /** Corre antes de cada ferramenta. Uma exceção aqui bloqueia a chamada. */
    async before(call: GuardCall): Promise<GuardResult | undefined> {
      const { toolName, params, sessionId, runId, toolCallId } = call;
      if (!CLEAN_TOOLS.has(toolName)) {
        if (sessionId !== undefined) await exposure.markExposed(sessionId);
        return undefined;
      }

      const teaches = toolName === "astro_procedure_save";
      const inHisName = teaches || (params["origin"] === "user"
        && (toolName === "astro_memory_save" || toolName === "astro_memory_correct"));
      if (!inHisName && toolName !== "astro_memory_forget" && toolName !== "astro_procedure_forget") return undefined;
      if (call.senderIsOwner !== true || toolCallId === undefined) {
        return block("só um pedido do próprio usuário pode fazer isto.");
      }
      // A confirmação de esquecer é pedida pela política, que a classifica no nível 2.
      if (!inHisName) return undefined;

      if (sessionId !== undefined && !(await exposure.isExposed(sessionId))) {
        recordApproval(runId, toolCallId);
        return undefined;
      }
      return {
        requireApproval: {
          title: teaches ? "ASTRO: aprender este procedimento?" : "ASTRO: guardar isto como dito por você?",
          description: describe(params),
          severity: "warning",
          allowedDecisions: ["allow-once", "deny"],
          timeoutMs: 600_000,
          onResolution: (decision) => {
            if (decision === "allow-once") recordApproval(runId, toolCallId);
          },
        },
      };
    },
  };
}
