import { ask, isFromOwner, recordApproval, type ApprovalRequest } from "@astro/policy";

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
  "astro_calendar_list", "astro_calendar_create", "astro_mail_send",
  // Só devolvem o estado das lâmpadas e os nomes que o dono lhes deu.
  "astro_home_list", "astro_home_set", "astro_home_sync", "astro_home_say", "astro_home_alexa", "astro_home_routine",
  // O agente de tarefas só vê o pedido e a lista. O de pesquisa lê páginas, por isso não está aqui.
  "astro_tasks", "astro_agent_plan",
  // Só o relatório traz texto das páginas, e aí é o plugin dos agentes que regista a leitura.
  "astro_research_long",
  // Da previsão saem números e o nome da cidade; de uma página vigiada, só o preço e se há em estoque.
  "astro_weather", "astro_watch",
  // Só read traz títulos, e a própria ferramenta regista a leitura.
  "astro_news",
  // Listar e ler ficheiros regista-se no próprio plugin do PC.
  "astro_pc",
  "session_status", "get_goal", "create_goal", "update_goal", "progress_card", "ask_user", "astro_tools_open",
]);

const block = (reason: string): GuardResult => ({ block: true, blockReason: `ASTRO: ${reason}` });

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** Palavras com que o modelo põe na terceira pessoa o que ela disse, e as que não dizem nada sozinhas. */
const FRAME = new Set(("usuario pessoa ele ela dele dela seu sua seus suas chama gosta prefere quer deseja tem mora trabalha usa esta como "
  + "o a os as e um uma de do da dos das em no na nos nas por pelo pela para pra com que se ao sobre").split(" "));
const DENIES = new Set(["nao", "nunca", "sem", "nenhum", "nenhuma", "jamais"]);
/** Só o fim pode mudar, como em "acompanho" e "acompanhar". "Comprar" e "compare" são palavras diferentes. */
function same(one: string, other: string): boolean {
  if (one === other) return true;
  const longest = Math.max(one.length, other.length);
  if (longest < 5 || /\d/.test(one)) return false;
  return one.slice(0, Math.max(4, longest - 2)) === other.slice(0, Math.max(4, longest - 2));
}

/** O facto só tem palavras que ela disse há pouco: já o disse uma vez, não é preciso confirmar outra. */
export function saidAlready(content: unknown, messages: readonly string[]): boolean {
  const words = plain(String(content));
  const heard = messages.map(plain);
  const own = words.filter((word) => !FRAME.has(word) && !DENIES.has(word));
  const has = (message: readonly string[], word: string) => message.some((one) => same(one, word));
  // "Não gosto de café" não pode passar a "gosta de café", nem o contrário.
  const denied = heard.filter((message) => own.some((word) => has(message, word))).flat().some((word) => DENIES.has(word));
  return own.length > 0 && own.every((word) => heard.some((message) => has(message, word))) && words.some((word) => DENIES.has(word)) === denied;
}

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

      const hers = !teaches && sessionId !== undefined && saidAlready(params["content"], saidIn(sessionId));
      if (hers || sessionId !== undefined && !(await exposure.isExposed(sessionId))) {
        recordApproval(runId, toolCallId);
        return undefined;
      }
      return ask({ title: teaches ? "ASTRO: aprender este procedimento?" : "ASTRO: guardar isto como dito por você?", params, runId, toolCallId });
    },
  };
}
