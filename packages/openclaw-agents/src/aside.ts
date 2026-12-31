import { answered, isLong, isTalk } from "@astro/policy";
import { postNotice } from "@astro/openclaw-agenda/post";
import type { createExposure } from "@astro/memory/exposure";
import { earlier } from "@astro/openclaw-models/history";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import { deleteSessionEntry } from "openclaw/plugin-sdk/session-store-runtime";

/** Uma conversa à parte, onde se responde a outra pergunta enquanto o Claude acaba a anterior (docs/adr/0065-perguntar-ao-lado.md). */
const ASIDE = /^agent:([^:]+):aparte-[\w-]{1,100}$/;
const MAX_TEXT = 20_000;
/** O que o modelo fica a saber da resposta. O resto está escrito na conversa. */
const MAX_NOTE = 1_500;
/** Uma parada há este tempo é de uma página que se fechou a meio. */
const OLD_MS = 10 * 60_000;

const invalid = { code: "INVALID_REQUEST", message: "Pergunta ao lado inválida." } as const;
const text = (value: unknown): value is string => typeof value === "string" && value.length <= MAX_TEXT;
/** Mensagens de antes que vão com a pergunta. */
const MOST_BEFORE = 16;
/** Só reticências: achou que não era com ele. */
const silent = (answer: string) => !/[\p{L}\p{N}]/u.test(answer);

/** A conversa à parte e a conversa de onde veio, se forem mesmo isso. */
export function pairOf(aside: unknown, parent: unknown): { aside: string; parent: string; agentId: string } | undefined {
  if (typeof aside !== "string" || typeof parent !== "string" || !isTalk(parent) || ASIDE.test(parent)) return undefined;
  const agentId = ASIDE.exec(aside)?.[1];
  return agentId === undefined || aside === parent || !parent.startsWith(`agent:${agentId}:`) ? undefined : { aside, parent, agentId };
}

type Exposure = Pick<ReturnType<typeof createExposure>, "isExposed" | "markExposed">;

/** Regista os pedidos da página. Devolve o que apaga as conversas esquecidas. */
export function registerAsides(api: OpenClawPluginApi, { isExposed, markExposed, warn }: Exposure & { warn(message: string): void }): () => Promise<void> {
  const sessions = api.runtime.agent.session;
  /** O que o modelo precisa de saber em cada uma: o OpenClaw não deixa copiar uma conversa com uma resposta a meio. */
  const known = new Map<string, string>();

  /** O que se leu de fora numa conversa também conta na outra: o texto passa de uma para a outra. */
  async function spread(agentId: string, from: string, to: string): Promise<void> {
    const [source, target] = await Promise.all([from, to].map((sessionKey) => sessions.getSessionEntryAsync({ agentId, sessionKey })));
    if (!source || !target) throw new Error("falta uma das conversas");
    if (await isExposed(source.sessionId)) await markExposed(target.sessionId);
  }

  api.registerGatewayMethod("astro.aside.can", ({ params, respond }) => respond(true, { long: isLong(String(params["runId"])) }), { scope: "operator.write" });

  api.registerGatewayMethod("astro.aside.begin", async ({ params, respond }) => {
    const pair = pairOf(params["sessionKey"], params["parent"]);
    if (!pair || !text(params["pending"])) return respond(false, undefined, invalid);
    try {
      const { messages } = await api.runtime.subagent.getSessionMessages({ sessionKey: pair.parent, limit: MOST_BEFORE });
      // Depois de ler, para contar também o que entrou entretanto.
      await spread(pair.agentId, pair.parent, pair.aside);
      const before = earlier(messages, params["pending"]);
      known.set(pair.aside, `${before === undefined ? "" : `${before}\n\n`}Você ainda está preparando, à parte, a resposta ao pedido anterior (${JSON.stringify(params["pending"])}), e ela vai chegar sozinha. `
        + "Responda só à mensagem de agora, sem falar desse pedido.");
      respond(true, {});
    } catch (error) {
      warn(`pergunta ao lado: ${String(error)}`);
      respond(false, undefined, { code: "UNAVAILABLE", message: "Não foi possível perguntar à parte." });
    }
  }, { scope: "operator.admin" });

  api.registerGatewayMethod("astro.aside.end", async ({ params, respond }) => {
    const { id, question, answer } = params;
    const pair = pairOf(params["sessionKey"], params["parent"]);
    if (!pair || typeof id !== "string" || !text(question) || !text(answer)) return respond(false, undefined, invalid);
    try {
      // Primeiro a marca: se falhar, o texto não chega à conversa.
      await spread(pair.agentId, pair.aside, pair.parent);
      if (answer.trim() === "") answered(pair.parent, "aside", `${JSON.stringify(question)}, que a pessoa interrompeu a meio`);
      else if (!silent(answer)) {
        await postNotice(api.runtime, pair.parent, { type: "aside", text: `> ${question.replace(/\s*\n\s*/g, " ")}\n\n${answer}` }, `astro-aside:${id}`);
        answered(pair.parent, "aside", `a ${JSON.stringify(question)}, com ${JSON.stringify(answer.slice(0, MAX_NOTE))}`);
      }
      known.delete(pair.aside);
      respond(true, {});
    } catch (error) {
      warn(`pergunta ao lado: ${String(error)}`);
      respond(false, undefined, { code: "UNAVAILABLE", message: "A resposta não ficou guardada na conversa." });
    }
  }, { scope: "operator.admin" });

  api.on("before_prompt_build", (_event, { sessionKey }) => {
    const prependContext = sessionKey === undefined ? undefined : known.get(sessionKey);
    return prependContext === undefined ? undefined : { prependContext };
  });

  return async () => {
    for (const agentId of new Set([...known.keys()].map((key) => key.split(":")[1]!).concat("main"))) {
      for (const { sessionKey, entry } of await sessions.listSessionEntriesAsync({ agentId })) {
        if (!ASIDE.test(sessionKey) || Date.now() - entry.updatedAt < OLD_MS) continue;
        known.delete(sessionKey);
        await deleteSessionEntry({ agentId, sessionKey }).catch((error: unknown) => warn(`conversa à parte por apagar: ${String(error)}`));
      }
    }
  };
}
