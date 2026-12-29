import { bringsDocuments } from "@astro/openclaw-documents/bridge";
import { offerSigns } from "@astro/openclaw-watch/signs";
import { agentOf, isTalk, personSaid } from "@astro/policy";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { createBudget, dayIn } from "./budget.ts";
import { createChain, routeTo } from "./chain.ts";
import { stumbles } from "./classify.ts";
import { Handover } from "./handover.ts";
import { earlier } from "./history.ts";
import { createOpener } from "./opener.ts";
import { createRouter } from "./router.ts";
import { Said } from "./said.ts";
import { slim, type Request } from "./slim.ts";
import { steady } from "./steady.ts";
import { OPEN } from "./tools.ts";
import { Warm } from "./warm.ts";

/** O nome que infra/host/modelos.sh dá à Cloudflare. */
const FREE = "workers-ai";
/** Como se chegou a este número: docs/adr/0010-modelos-de-ia.md. */
const EXTRA_A_DAY = 30;

export default definePluginEntry({
  id: "astro-models",
  name: "ASTRO Models",
  description: "Escolhe o modelo de cada pedido: gratuito no dia a dia, plano Pro quando exige raciocínio",
  register(api) {
    const complex = api.pluginConfig?.["complex"];
    if (typeof complex !== "string") throw new Error("astro-models: falta o modelo complexo");
    const router = createRouter(complex);
    const everyday = api.config.agents?.defaults?.model;
    const chain = createChain(typeof everyday === "object" ? [everyday.primary, ...(everyday.fallbacks ?? [])].filter((model) => model !== undefined) : []);
    // Se o Pro recusar, as perguntas de sempre não esperam por ele outra vez: respondem os gratuitos.
    const pro = createChain([complex]);
    const zone = api.config.agents?.defaults?.userTimezone;
    if (!zone) throw new Error("astro-models: falta agents.defaults.userTimezone");
    const shelf = api.runtime.state.openKeyedStoreV2<number>({ namespace: "extra-pro", maxEntries: 7 });
    const limit = api.pluginConfig?.["extraPerDay"];
    const extra = createBudget(typeof limit === "number" ? limit : EXTRA_A_DAY, shelf, dayIn(zone));
    offerSigns({ resting: chain.resting, extra: extra.used });
    const said = new Said();
    const handover = new Handover();
    const warm = new Warm(api.runtime.subagent);
    api.on("before_agent_run", (_event, { sessionKey }) => {
      if (warm.has(sessionKey)) return { outcome: "block", reason: "só para aquecer" };
      warm.used();
      return undefined;
    });
    api.registerService({
      id: "astro-models",
      apiVersion: 2,
      start({ scheduler }) {
        scheduler.schedule({
          id: "aquecer", delayMs: 5_000, everyMs: 15_000,
          run: async () => {
            try {
              const ms = await warm.run();
              if (ms !== undefined) api.logger.info(`astro-models: aquecido em ${ms} ms`);
            } catch (error) {
              api.logger.warn(`astro-models: não aqueceu: ${String(error)}`);
            }
          },
        });
      },
    });
    api.on("before_model_resolve", async (event, context) => {
      const { sessionKey } = context;
      // Um trabalho entregue a um agente é sempre dos difíceis, seja qual for o texto.
      if (agentOf(sessionKey) !== undefined) return router.complex;
      const hard = router.route(sessionKey ?? "", event.prompt, bringsDocuments(context.runId));
      if (hard) return hard;
      const words = personSaid(event, context);
      // Só as palavras da pessoa: um aviso ou uma tarefa marcada não gastam o Pro.
      if (isTalk(sessionKey) && stumbles(words) && pro.resting().length === 0) {
        const allowed = await extra.take();
        const { used, limit } = extra.used();
        api.logger.info(`astro-models: pergunta das que o gratuito erra, ${allowed ? "foi" : "não foi"} para o Pro (${used} de ${limit} hoje)`);
        // Aqui há reservas, ao contrário dos trabalhos difíceis: sem o Pro, respondia o gratuito.
        if (allowed) {
          if (context.runId) handover.asked(context.runId, sessionKey, words);
          return routeTo(complex, chain.able());
        }
      }
      return chain.route();
    });
    api.on("before_tool_call", (_event, { sessionKey }) => { if (sessionKey) handover.acted(sessionKey); });
    api.on("model_call_ended", ({ provider, model, outcome, failureKind }) => {
      const name = `${provider}/${model}`;
      if (outcome === "completed") chain.answered(name);
      // Com `failureKind`, foi a ligação que falhou ou alguém que parou a resposta.
      else if (failureKind === undefined) chain.refused(name);
    });
    api.on("model_call_started", ({ runId }) => { if (handover.moved(runId)) pro.refused(complex); });
    api.on("agent_end", ({ runId, success }, context) => {
      const end = handover.ended(runId ?? context.runId, success);
      if (end) pro[end](complex);
    });
    // Nesta fase o OpenClaw já decidiu se o Claude Code retoma a conversa. Os outros modelos
    // recebem sempre o histórico completo e não dizem nada aqui.
    api.on("before_prompt_build", (event) => {
      said.note(event.currentUserMessage ?? event.prompt);
      if (event.continuity === undefined || event.continuity.state === "resumed") return undefined;
      const prependContext = earlier(event.messages, event.currentUserMessage ?? event.prompt);
      return prependContext === undefined ? undefined : { prependContext };
    }, { requiresToolAuthority: true });
    // A quota gratuita gasta-se sobretudo com o que cada pedido leva. Isto corre a cada volta, por isso
    // as ferramentas que o modelo pede a meio aparecem logo na seguinte. O Claude não passa por aqui.
    api.registerProvider({
      id: FREE, label: "Cloudflare Workers AI", auth: [],
      wrapStreamFn: ({ streamFn }) => {
        if (!streamFn) return streamFn;
        const firm = steady(streamFn, {
          slow: () => api.logger.info("astro-models: o modelo demorou, fez-se outro pedido igual"),
          timed: (firstMs, allMs) => api.logger.info(`astro-models: primeira frase em ${firstMs} ms, resposta em ${allMs} ms`),
          split: () => api.logger.info("astro-models: vieram duas chamadas coladas, separaram-se"),
          stuck: () => api.logger.info("astro-models: as ferramentas falharam de seguida, respondeu-se com o que havia"),
          promised: (again) => api.logger.info(`astro-models: prometeu e não fez, ${again ? "pediu-se outra vez" : "desistiu-se"}`),
        });
        return Object.assign(
          ((model, context, options) => firm(model, slim(handover.clean(context as Request), said) as typeof context, options)) as typeof streamFn,
          { preservesGenericCompatibility: true as const },
        );
      },
    });
    api.registerTool({ contextVersion: 2, create: (context) => context.senderIsOwner === true ? createOpener() : null }, { names: [OPEN] });
    api.on("session_end", (event) => { if (event.sessionKey) router.forget(event.sessionKey); });
  },
});
