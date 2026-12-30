import { normalize } from "@astro/openclaw-agents/links";
import { ask, isFromOwner, ownerAsked, recordApproval, type ApprovalRequest } from "@astro/policy";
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
/** O tema vai para o Google: tem de ser o que a pessoa escreveu há pouco. */
const saidBy = (messages: readonly string[], topic: unknown) => {
  const words = plain(String(topic));
  return words !== "" && messages.some((message) => ` ${plain(message)} `.includes(` ${words} `));
};
/** Para ler basta que cada palavra seja dela: assim nada da memória sai no endereço. */
const wordsOf = (messages: readonly string[], topic: unknown) => {
  const said = new Set(messages.flatMap((message) => plain(message).split(" ")));
  return plain(String(topic)).split(" ").every((word) => said.has(word));
};

/**
 * Um endereço composto pelo modelo podia levar dados da memória para fora. Sem perguntar, só se vigia
 * um que a própria pessoa escreveu, numa conversa que não leu conteúdo externo. O resto mostra-se antes.
 * Um tema de notícias com as palavras dela segue-se sempre sem perguntar: só leva o que ela disse e desfaz-se.
 */
export function createGuard(isExposed: (sessionId: string) => Promise<boolean>, linksOf: (sessionKey: string) => readonly string[], saidIn: (sessionKey: string) => readonly string[] = () => []) {
  return async ({ toolName, params, toolCallId, runId, sessionId, sessionKey, senderIsOwner }: GuardCall): Promise<GuardResult | undefined> => {
    const news = toolName === NEWS;
    if (toolName !== WATCH && !news || params["action"] === "list") return undefined;
    const said = saidIn(sessionKey ?? "");
    if (news && (params["action"] ?? "read") === "read") {
      return params["topic"] === undefined || wordsOf(said, params["topic"]) ? undefined : block("em topic, use só palavras que a pessoa disse.");
    }
    if (!isFromOwner({ senderIsOwner, runId, toolCallId }) || toolCallId === undefined || sessionKey === undefined) return block("só um pedido do próprio usuário pode mudar isto.");
    const adding = params["action"] === (news ? "follow" : "add");
    const link = normalize(String(params["url"]));
    const knownLink = link !== undefined && linksOf(sessionKey).includes(link);
    const hers = news && saidBy(said, params["topic"]) && params["url"] === undefined;
    const known = !adding || hers || knownLink && (!news || saidBy(said, params["topic"]));
    // Deixar de vigiar ou de seguir só tira o que ela tinha pedido, e desfaz-se.
    if (hers || !adding && ownerAsked({ sessionId, runId, texts: [] })) {
      recordApproval(runId, toolCallId);
      return undefined;
    }
    if (known && sessionId !== undefined && !(await isExposed(sessionId))) {
      recordApproval(runId, toolCallId);
      return undefined;
    }
    return ask({ title: news ? (adding ? "ASTRO: seguir notícias deste tema?" : "ASTRO: deixar de seguir este tema?") : adding ? "ASTRO: vigiar esta página?" : "ASTRO: parar de vigiar isto?", params, runId, toolCallId });
  };
}
