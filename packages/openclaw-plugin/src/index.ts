import { agentOf, offerVerdict } from "@astro/policy";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { createGate } from "./gate.ts";

export default definePluginEntry({
  id: "astro-policy",
  name: "ASTRO Policy",
  description: "Níveis de autorização, registo de decisões e travão de emergência do ASTRO",
  register(api) {
    const dataDir = api.pluginConfig?.["dataDir"];
    if (typeof dataDir !== "string" || !dataDir.startsWith("/")) {
      throw new Error("astro-policy: dataDir tem de ser um caminho absoluto");
    }
    const gate = createGate(dataDir);
    // Só o que a política deixa fazer sem perguntar. O que precisa de autorização segue pelo modelo.
    offerVerdict((call) => gate.evaluate(call) === undefined);

    api.registerTrustedToolPolicy({
      id: "astro-levels",
      description: "Classifica cada chamada por nível e recusa o que não conhece",
      evaluate: (event, context) => gate.evaluate({ ...event, agent: agentOf(context.sessionKey) }),
    });
    // A página do ASTRO mostra por inteiro o que a pessoa vai aprovar, como o texto de um e-mail.
    api.registerGatewayMethod("astro.approval.full", async ({ params, respond }) => {
      respond(true, { text: gate.pending(String(params["toolCallId"])) ?? null });
    }, { scope: "operator.admin" });
    api.on("before_tool_call", () => gate.recheckBrake());
  },
});
