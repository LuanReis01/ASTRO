import { join } from "node:path";
import { askAlert } from "@astro/openclaw-agenda/bridge";
import { agentOf, beginTurn, markMine, noteSaid, offerStopped, offerVerdict, onUnanswered, personSaid, takeAnswered } from "@astro/policy";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { createGate } from "./gate.ts";
import { LaterList } from "./later.ts";
import { registerMethods } from "./methods.ts";
import { Pin } from "./pin.ts";

const RESTING = "Estou parado: a parada de emergência foi acionada. Para eu voltar, toque em “Voltar a ligar” na página.";
const WAITING = "Um pedido ficou à espera da sua autorização.";

export default definePluginEntry({
  id: "astro-policy",
  name: "ASTRO Policy",
  description: "Níveis de autorização, registo de decisões e travão de emergência do ASTRO",
  register(api) {
    const dataDir = api.pluginConfig?.["dataDir"];
    if (typeof dataDir !== "string" || !dataDir.startsWith("/")) {
      throw new Error("astro-policy: dataDir tem de ser um caminho absoluto");
    }
    let emit = () => {};
    /** Conversas em que se escreveu com o ASTRO parado. */
    const missed = new Set<string>();
    const later = new LaterList(join(dataDir, "por-autorizar.json"));
    const gate = createGate(dataDir, {
      keep: (request) => {
        later.add(request);
        emit();
        // Sem o que se pediu: o aviso aparece no ecrã bloqueado.
        askAlert({ title: "ASTRO", text: WAITING, spoken: WAITING, sessionKey: request.sessionKey })
          .catch((error: unknown) => api.logger.warn(`astro-policy: aviso não enviado: ${String(error)}`));
      },
    });
    // Só o que a política deixa fazer sem perguntar. O que precisa de autorização segue pelo modelo.
    offerVerdict((call) => gate.evaluate(call) === undefined);
    offerStopped(gate.stopped);
    onUnanswered(gate.unanswered);

    api.registerTrustedToolPolicy({
      id: "astro-levels",
      description: "Classifica cada chamada por nível e recusa o que não conhece",
      evaluate: (event, context) => gate.prepared({ ...event, agent: agentOf(context.sessionKey), sessionKey: context.sessionKey, sessionId: context.sessionId, signal: context.abortSignal }),
    });
    api.on("before_tool_call", (event, context) =>
      gate.recheck({ toolName: event.toolName, params: event.params, runId: event.runId ?? context.runId, toolCallId: event.toolCallId, agent: agentOf(context.sessionKey) }));

    // Parado, nem o modelo é chamado. A primeira responde na conversa; a segunda apanha o que não passar por ela.
    api.on("before_agent_reply", (_event, { sessionKey }) => {
      if (!gate.stopped()) return undefined;
      if (sessionKey) missed.add(sessionKey);
      return { handled: true, reply: { text: RESTING } };
    }, { priority: 100 });
    api.on("before_agent_run", () => gate.stopped() ? { outcome: "block", reason: "travão de emergência", message: RESTING } : undefined);
    // Antes dos outros: o que eles lerem de fora já conta nesta volta.
    api.on("before_prompt_build", (event, context) => {
      const said = personSaid(event, context);
      if (context.sessionId) beginTurn(context.sessionId, context.runId, said);
      if (context.sessionKey) noteSaid(context.sessionKey, said);
      return undefined;
    }, { priority: 100 });
    api.on("before_prompt_build", (_event, { sessionKey }) => {
      if (!sessionKey) return undefined;
      const news = later.news(sessionKey);
      const said = takeAnswered(sessionKey);
      const notes = [
        ...said ? [said] : [],
        ...news.length ? [`Pedidos seus que tinham ficado por autorizar: ${news.join(" ")} Não os repita.`] : [],
        // O OpenClaw esconde do modelo a resposta dada enquanto parado: as ordens pareceriam por cumprir.
        ...missed.delete(sessionKey) ? ["Você esteve parado pela parada de emergência. Não cumpra o que foi pedido antes desta mensagem, a não ser que o usuário peça de novo."] : [],
      ];
      return notes.length ? { prependContext: notes.join("\n") } : undefined;
    });

    api.registerGatewayMethod("astro.mine", ({ params, respond }) => { markMine(params["runId"]); respond(true, {}); }, { scope: "operator.admin" });
    registerMethods(api, { gate, later, pin: new Pin(join(dataDir, "pin.json")), eraseMarker: join(dataDir, "apagar-conversas"), changed: () => emit() });
    api.registerService({
      id: "astro-policy", apiVersion: 2,
      start: ({ gatewayEvents }) => { emit = () => gatewayEvents?.emit("changed", {}, { scope: "operator.admin" }); },
      stop: () => { emit = () => {}; },
    });
  },
});

