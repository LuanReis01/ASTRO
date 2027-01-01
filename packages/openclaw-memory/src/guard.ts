import { ask, isFromOwner, ownerAsked, recordApproval, saidAlready, type ApprovalRequest } from "@astro/policy";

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
  // Só repete, em palavras do próprio ASTRO, o que ele acabou de fazer.
  "astro_undo",
  // Quando o calendário traz texto de outras pessoas, é o próprio plugin do Google que regista a leitura.
  "astro_calendar_list", "astro_calendar_create", "astro_calendar_change", "astro_mail_send",
  // Só devolve o que a pessoa pediu para vigiar, e nunca o que os e-mails dizem.
  "astro_mail_watch",
  // Só devolvem o estado das lâmpadas e os nomes que o dono lhes deu.
  "astro_home_list", "astro_home_set", "astro_home_sync", "astro_home_say", "astro_home_alexa", "astro_home_routine",
  // O agente de tarefas só vê o pedido e a lista. O de pesquisa lê páginas, por isso não está aqui.
  "astro_tasks", "astro_projects", "astro_agent_plan",
  // Só discute o que o ASTRO lhe escreve desta conversa: não lê mais nada.
  "astro_agent_debate",
  // Só o relatório traz texto das páginas, e aí é o plugin dos agentes que regista a leitura.
  "astro_long",
  // Da previsão saem números e o nome da cidade; de uma página vigiada, só o preço e se há em estoque.
  "astro_weather", "astro_watch",
  // Só números e uma data.
  "astro_currency",
  // Só read traz títulos, e a própria ferramenta regista a leitura.
  "astro_news",
  // Só list traz texto escrito a partir de páginas, e a própria ferramenta regista a leitura.
  "astro_improvements",
  // Só diz que a mensagem ficou na página.
  "astro_message",
  // Só devolve o nome do ficheiro e os números das contas.
  "astro_document_write",
  // Ler e procurar registam a leitura no próprio plugin das notas. Criar e mudar só dizem o nome da nota.
  "astro_notes",
  // Listar e ler ficheiros regista-se no próprio plugin do PC.
  "astro_pc",
  // O nome que um aparelho dá a si próprio também se regista no plugin do PC.
  "astro_network",
  "session_status", "get_goal", "create_goal", "update_goal", "progress_card", "ask_user", "astro_tools_open",
]);

const block = (reason: string): GuardResult => ({ block: true, blockReason: `ASTRO: ${reason}` });

export function createGuard(exposure: Exposure, saidIn: (sessionId: string) => readonly string[] = () => []) {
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
      if (toolCallId === undefined || !isFromOwner(call)) {
        return block("só um pedido do próprio usuário pode fazer isto.");
      }
      // A confirmação de esquecer é pedida pela política, que a classifica no nível 3.
      if (!inHisName) return undefined;

      const hers = !teaches && sessionId !== undefined
        && (saidAlready(params["content"], saidIn(sessionId)) || ownerAsked({ sessionId, runId, texts: [params["content"]], order: false }));
      if (hers || sessionId !== undefined && !(await exposure.isExposed(sessionId))) {
        recordApproval(runId, toolCallId);
        return undefined;
      }
      // Sem provas de que foi ela, um facto novo não se pergunta: guarda-se sem o nome dela (tools.ts).
      if (toolName === "astro_memory_save") return undefined;
      return ask({ title: teaches ? "ASTRO: aprender este procedimento?" : "ASTRO: guardar isto como dito por você?", params, runId, toolCallId });
    },
  };
}
