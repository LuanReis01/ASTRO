import { bringsDocuments } from "@astro/openclaw-documents/bridge";
import { offerSigns } from "@astro/openclaw-watch/signs";
import { agentOf } from "@astro/policy";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { createChain } from "./chain.ts";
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
    offerSigns({ resting: chain.resting });
    const said = new Said();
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
    api.on("before_model_resolve", (event, context) => {
      const { sessionKey } = context;
      // Um trabalho entregue a um agente é sempre dos difíceis, seja qual for o texto.
      if (agentOf(sessionKey) !== undefined) return router.complex;
      return router.route(sessionKey ?? "", event.prompt, bringsDocuments(context.runId)) ?? chain.route();
    });
    api.on("model_call_ended", ({ provider, model, outcome, failureKind }) => {
      if (outcome === "completed") chain.answered(`${provider}/${model}`);
      // Com `failureKind`, foi a ligação que falhou ou alguém que parou a resposta.
      else if (failureKind === undefined) chain.refused(`${provider}/${model}`);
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
          ((model, context, options) => firm(model, slim(context as Request, said) as typeof context, options)) as typeof streamFn,
          { preservesGenericCompatibility: true as const },
        );
      },
    });
    api.registerTool({ contextVersion: 2, create: (context) => context.senderIsOwner === true ? createOpener() : null }, { names: [OPEN] });
    api.on("session_end", (event) => { if (event.sessionKey) router.forget(event.sessionKey); });
  },
});
