import { randomUUID } from "node:crypto";
import { createExposure } from "@astro/memory/exposure";
import { Habits } from "@astro/memory/habits";
import { askDue } from "@astro/openclaw-agents/bridge";
import { askDay } from "@astro/openclaw-google/bridge";
import { answered, isMine, isStopped, lastAnswered, noteDeed, offerPrepare, personSaid } from "@astro/policy";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { listDevicePairing } from "openclaw/plugin-sdk/device-bootstrap";
import pg from "pg";
import { Agenda } from "./agenda.ts";
import { type Alert, Alerts, createSend } from "./alerts.ts";
import { offerAlert } from "./bridge.ts";
import { clockNote, clockReply } from "./clock.ts";
import { contextFor, contextForTask } from "./context.ts";
import { agendaAsk, dayReply, mayAskAgenda } from "./day.ts";
import { createDelivery } from "./deliver.ts";
import { createGuard } from "./guard.ts";
import { createHost } from "./host.ts";
import { createMeetings } from "./meetings.ts";
import { registerMethods } from "./methods.ts";
import { asksTask, createTools, TOOLS } from "./tools.ts";
import { UNDO, Undo } from "./undo.ts";
import { rhythm } from "./words.ts";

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
    /** As últimas palavras dela por conversa. O modelo gratuito marca às vezes um lembrete quando ela pediu que ele fizesse algo. */
    const latest = new Map<string, string>();
    offerPrepare("astro_agenda_create", async (params, sessionKey) =>
      params["kind"] === "reminder" && asksTask(latest.get(sessionKey ?? "") ?? "") ? { params: { ...params, kind: "task" } } : undefined);
    const guard = createGuard(isExposed, undo, (sessionId) => said.get(sessionId) ?? []);
    const alerts = new Alerts(pool, {
      send: createSend(api.config.gateway?.publicOrigin ?? "https://astro.invalid"),
      approved: async () => new Set((await listDevicePairing()).paired.map((device) => device.deviceId)),
      warn: (message) => api.logger.warn(`astro-agenda: ${message}`),
    });
    let tellPages: (alert: Alert & { readonly id: string }) => void = () => {};
    /** Uma página aberta sabe já, mesmo sem os avisos do navegador ligados. Os outros dispositivos sabem pelo aviso. */
    const send = (alert: Alert) => {
      const one = { ...alert, id: randomUUID() };
      tellPages(one);
      return alerts.send(one);
    };
    registerMethods(api, alerts);
    // Para a página do dono. Cancelar passa pela política, como quando é o modelo a pedir.
    api.registerGatewayMethod("astro.agenda.list", async ({ respond }) => {
      try {
        const upcoming = await agenda.upcoming();
        respond(true, { upcoming: upcoming.map((entry) => ({ id: entry.id, kind: entry.kind, content: entry.content, at: entry.nextAt!.getTime(), repeat: entry.repeat === "once" ? null : rhythm(entry) })) });
      } catch (error) {
        api.logger.warn(`astro-agenda: a página não leu a agenda: ${String(error)}`);
        respond(false, undefined, { code: "UNAVAILABLE", message: "A agenda não está disponível agora." });
      }
    }, { scope: "operator.admin" });
    const meetings = createMeetings(zone);
    // À parte, para o Google não atrasar os lembretes. Não passa pelo modelo, por isso não marca a conversa como exposta.
    api.registerGatewayMethod("astro.agenda.calendar", async ({ respond }) => {
      try {
        const found = await meetings();
        respond(true, { linked: found !== undefined, meetings: found ?? [] });
      } catch (error) {
        api.logger.warn(`astro-agenda: a página não leu o calendário: ${String(error)}`);
        respond(false, undefined, { code: "UNAVAILABLE", message: "O Google Calendar não respondeu." });
      }
    }, { scope: "operator.admin" });
    const host = createHost(api, { isExposed, context: () => contextForTask(agenda, zone), alert: send });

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
    const habits = new Habits(pool, zone);
    // "O que eu tenho amanhã?": o calendário já está lido, e o modelo só o repetia. Só ao dono, e só pela página.
    api.on("before_agent_reply", async ({ cleanedBody }, { sessionKey, sessionId, runId }) => {
      if (!sessionKey || !isMine(runId)) return undefined;
      const now = new Date();
      const asked = agendaAsk(cleanedBody, zone, lastAnswered(sessionKey) === "agenda", now.getTime());
      if (!asked) return undefined;
      try {
        const [reminders, calendar, due] = await Promise.all([agenda.on(asked.date, now), askDay(asked.date), asked.ahead === 0 ? askDue(asked.date) : undefined]);
        // Fica no histórico, e outra pessoa pode ter escrito os títulos.
        if (calendar?.external && sessionId) await markExposed(sessionId);
        const time = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
        answered(sessionKey, "agenda", `à pergunta sobre o que ele tem marcado ${asked.name}`);
        void habits.hear(cleanedBody).catch((error: unknown) => api.logger.warn(`astro-agenda: ${String(error)}`));
        return { handled: true, reply: { text: dayReply(asked, reminders, calendar, due, time) } };
      } catch (error) {
        // Fica para o modelo, que diz o que não conseguiu ler.
        api.logger.warn(`astro-agenda: a agenda não se leu: ${String(error)}`);
        return undefined;
      }
    }, { eligibleTriggers: ["user"] });
    api.on("before_prompt_build", ({ messages }) => {
      const prependContext = clockNote(messages);
      return prependContext === undefined ? undefined : { prependContext };
    });

    api.on("before_prompt_build", async (event, context) => {
      const { sessionKey, sessionId, runId, toolAuthority } = context;
      if (!sessionKey || !runId || !toolAuthority?.allows("astro_agenda_list")) return undefined;
      latest.delete(sessionKey);
      latest.set(sessionKey, personSaid(event, context));
      if (latest.size > MOST_TALKS) latest.delete(latest.keys().next().value!);
      if (sessionId) {
        const heard = [...said.get(sessionId) ?? [], personSaid(event, context)].slice(-MOST_SAID);
        said.delete(sessionId);
        said.set(sessionId, heard);
        if (said.size > MOST_TALKS) said.delete(said.keys().next().value!);
      }
      try {
        const { text, external } = await contextFor(agenda, zone, { sessionKey, runId, asks: mayAskAgenda(personSaid(event, context)) });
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
      start({ scheduler, gatewayEvents }) {
        tellPages = (alert) => gatewayEvents?.emit("spoken", { id: alert.id, text: alert.spoken }, { scope: "operator.admin" });
        offerAlert((alert) => {
          noteDeed(alert.text, "notice");
          return send(alert);
        });
        scheduler.schedule({
          id: "lembretes", delayMs: 0, everyMs: TICK_MS,
          run: async () => { await agenda.collect(); await delivery.reminders(scheduler.signal); },
        });
        scheduler.schedule({ id: "dispositivos", delayMs: 0, everyMs: DEVICES_MS, run: () => alerts.remember().then(() => undefined, () => undefined) });
        // À parte, para uma tarefa demorada não atrasar os lembretes.
        scheduler.schedule({ id: "tarefas", delayMs: 0, everyMs: TICK_MS, run: async () => { if (!isStopped()) await delivery.tasks(scheduler.signal); } });
      },
      stop: () => { offerAlert(undefined); tellPages = () => {}; return pool.end(); },
    });
  },
});
