import { bringsDocuments } from "@astro/openclaw-documents/bridge";
import { agentOf } from "@astro/policy";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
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
    api.on("before_model_resolve", (event, context) => {
      const { sessionKey } = context;
      // Um trabalho entregue a um agente é sempre dos difíceis, seja qual for o texto.
      return agentOf(sessionKey) === undefined ? router.route(sessionKey ?? "", event.prompt, bringsDocuments(context.runId)) : router.complex;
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
