import { bringsDocuments } from "@astro/openclaw-documents/bridge";
import { offerSigns } from "@astro/openclaw-watch/signs";
import { agentOf } from "@astro/policy";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { createChain } from "./chain.ts";
import { earlier } from "./history.ts";
import { createRouter } from "./router.ts";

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
      if (event.continuity === undefined || event.continuity.state === "resumed") return undefined;
      const prependContext = earlier(event.messages, event.currentUserMessage ?? event.prompt);
      return prependContext === undefined ? undefined : { prependContext };
    }, { requiresToolAuthority: true });
    api.on("session_end", (event) => { if (event.sessionKey) router.forget(event.sessionKey); });
  },
});
