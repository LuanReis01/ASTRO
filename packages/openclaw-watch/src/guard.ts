import { normalize } from "@astro/openclaw-agents/links";
import { ask, isFromOwner, recordApproval, type ApprovalRequest } from "@astro/policy";
import { NEWS, WATCH } from "./tools.ts";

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

const plain = (text: string) => text.normalize("NFD").replace(/[^\p{L}\p{N}]+/gu, " ").toLowerCase().trim();
/** O tema vai para o Google: tem de ser o que a pessoa acabou de escrever. */
const saidBy = (message: string | undefined, topic: unknown) => {
  const words = plain(String(topic));
  return words !== "" && ` ${plain(message ?? "")} `.includes(` ${words} `);
};

/**
 * Um endereço composto pelo modelo podia levar dados da memória para fora. Sem perguntar, só se vigia
 * um que a própria pessoa escreveu, numa conversa que não leu conteúdo externo. O resto mostra-se antes.
 */
export function createGuard(isExposed: (sessionId: string) => Promise<boolean>, linksOf: (sessionKey: string) => readonly string[], messageOf: (runId: string) => string | undefined = () => undefined) {
  return async ({ toolName, params, toolCallId, runId, sessionId, sessionKey, senderIsOwner }: GuardCall): Promise<GuardResult | undefined> => {
    const news = toolName === NEWS;
    if (toolName !== WATCH && !news || params["action"] === "list" || news && params["action"] === "read") return undefined;
    if (!isFromOwner({ senderIsOwner, runId, toolCallId }) || toolCallId === undefined || sessionKey === undefined) return block("só um pedido do próprio usuário pode mudar isto.");
    const adding = params["action"] === (news ? "follow" : "add");
    const link = normalize(String(params["url"]));
    const knownLink = link !== undefined && linksOf(sessionKey).includes(link);
    const known = !adding || (news ? saidBy(messageOf(runId ?? ""), params["topic"]) && (params["url"] === undefined || knownLink) : knownLink);
    if (known && sessionId !== undefined && !(await isExposed(sessionId))) {
      recordApproval(runId, toolCallId);
      return undefined;
    }
    return ask({ title: news ? (adding ? "ASTRO: seguir notícias deste tema?" : "ASTRO: deixar de seguir este tema?") : adding ? "ASTRO: vigiar esta página?" : "ASTRO: parar de vigiar isto?", params, runId, toolCallId });
  };
}
