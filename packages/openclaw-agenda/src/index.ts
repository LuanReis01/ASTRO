import { createExposure } from "@astro/memory/exposure";
import { isStopped } from "@astro/policy";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { listDevicePairing } from "openclaw/plugin-sdk/device-bootstrap";
import pg from "pg";
import { Agenda } from "./agenda.ts";
import { Alerts, createSend } from "./alerts.ts";
import { offerAlert } from "./bridge.ts";
import { clockNote, clockReply } from "./clock.ts";
import { contextFor, contextForTask } from "./context.ts";
import { createDelivery } from "./deliver.ts";
import { createGuard } from "./guard.ts";
import { createHost } from "./host.ts";
import { registerMethods } from "./methods.ts";
import { createTools, TOOLS } from "./tools.ts";
import { UNDO, Undo } from "./undo.ts";

const TICK_MS = 10_000;
const DEVICES_MS = 60 * 60_000;

/** "Me lembra de ligar ao Rui", "Amanhã às dez": o pedido pode vir em duas mensagens. */
const MOST_SAID = 3;
const MOST_TALKS = 50;

export default definePluginEntry({
  id: "astro-agenda",
  name: "ASTRO Agenda",
  description: "Lembretes, tarefas agendadas e resumo da manhã",
  register(api) {
    const connectionString = process.env["ASTRO_DATABASE_URL"];
    if (!connectionString) throw new Error("astro-agenda: falta a variável ASTRO_DATABASE_URL");
    const zone = api.config.agents?.defaults?.userTimezone;
    if (!zone) throw new Error("astro-agenda: falta agents.defaults.userTimezone");
    const pool = new pg.Pool({ connectionString, max: 3, connectionTimeoutMillis: 5_000 });
    // Sem isto, uma ligação parada que o servidor feche derruba o Gateway.
    pool.on("error", (error) => api.logger.warn(`astro-agenda: ${error.message}`));
    const agenda = new Agenda(pool, zone);
    // Só para saber que conversas leram conteúdo externo.
    const { isExposed, markExposed } = createExposure(pool);
    const undo = new Undo(isExposed);
    /** O que a pessoa disse por último em cada conversa. */
    const said = new Map<string, string[]>();
    const guard = createGuard(isExposed, undo, (sessionId) => said.get(sessionId) ?? []);
    const alerts = new Alerts(pool, {
      send: createSend(api.config.gateway?.publicOrigin ?? "https://astro.invalid"),
      approved: async () => new Set((await listDevicePairing()).paired.map((device) => device.deviceId)),
      warn: (message) => api.logger.warn(`astro-agenda: ${message}`),
    });
    registerMethods(api, alerts);
    const host = createHost(api, { isExposed, context: () => contextForTask(agenda, zone), alert: (alert) => alerts.send(alert) });

    api.registerTool({
      contextVersion: 2,
      create: (context) => context.senderIsOwner === true && context.sessionKey !== undefined
        ? [
          ...createTools(agenda, zone, { sessionKey: context.sessionKey, runId: context.runId, assertCurrent: context.assertInvocationCurrent }),
          undo.tool({ runId: context.runId, assertCurrent: context.assertInvocationCurrent }),
        ]
        : null,
    }, { names: [...TOOLS, UNDO] });

    api.on("before_tool_call", (event, context) => {
      host.saw(context.sessionKey, context.sessionId);
      return guard.before({
        toolName: event.toolName,
        params: event.params,
        toolCallId: event.toolCallId,
        runId: event.runId ?? context.runId,
        sessionId: context.sessionId,
        sessionKey: context.sessionKey,
        senderIsOwner: context.requester?.senderIsOwner,
      });
    });

    api.on("before_agent_reply", ({ cleanedBody }) => {
      const text = clockReply(cleanedBody, zone);
      return text === undefined ? undefined : { handled: true, reply: { text } };
    }, { eligibleTriggers: ["user"] });
    api.on("before_prompt_build", ({ messages }) => {
      const prependContext = clockNote(messages);
      return prependContext === undefined ? undefined : { prependContext };
    });

    api.on("before_prompt_build", async (event, context) => {
      const { sessionKey, sessionId, runId, toolAuthority } = context;
      if (!sessionKey || !runId || !toolAuthority?.allows("astro_agenda_list")) return undefined;
      if (sessionId) {
        const heard = [...said.get(sessionId) ?? [], event.currentUserMessage ?? event.prompt].slice(-MOST_SAID);
        said.delete(sessionId);
        said.set(sessionId, heard);
        if (said.size > MOST_TALKS) said.delete(said.keys().next().value!);
      }
      try {
        const { text, external } = await contextFor(agenda, zone, { sessionKey, runId });
        // Sem esta marca, o texto de fora podia passar por dito pelo usuário.
        if (external && sessionId) await markExposed(sessionId);
        toolAuthority.assertActive();
        return { prependContext: text };
      } catch (error) {
        api.logger.error(`astro-agenda: não foi possível ler a agenda: ${String(error)}`);
        return undefined;
      }
    }, { requiresToolAuthority: true });

    const delivery = createDelivery(agenda, zone, host);
    api.registerService({
      id: "astro-agenda",
      apiVersion: 2,
      start({ scheduler }) {
        offerAlert((alert) => alerts.send(alert));
        scheduler.schedule({
          id: "lembretes", delayMs: 0, everyMs: TICK_MS,
          run: async () => { await agenda.collect(); await delivery.reminders(scheduler.signal); },
        });
        scheduler.schedule({ id: "dispositivos", delayMs: 0, everyMs: DEVICES_MS, run: () => alerts.remember().then(() => undefined, () => undefined) });
        // À parte, para uma tarefa demorada não atrasar os lembretes.
        scheduler.schedule({ id: "tarefas", delayMs: 0, everyMs: TICK_MS, run: async () => { if (!isStopped()) await delivery.tasks(scheduler.signal); } });
      },
      stop: () => { offerAlert(undefined); return pool.end(); },
    });
  },
});
