import { askRecall } from "@astro/memory/bridge";
import { createExposure } from "@astro/memory/exposure";
import { findDocument } from "@astro/openclaw-documents/bridge";
import { askAlert } from "@astro/openclaw-agenda/bridge";
import { postNotice } from "@astro/openclaw-agenda/post";
import { offerSigns } from "@astro/openclaw-watch/signs";
import { isStopped, isTalk, offerPrepare } from "@astro/policy";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import pg from "pg";
import { Account, takeCredentials } from "./account.ts";
import { attachable } from "./attachments.ts";
import { alertOf, arrivalsOf, lineOf, MailWatches, type Arrival } from "./arrivals.ts";
import { offerDay } from "./bridge.ts";
import { briefFor, noticeFor } from "./brief.ts";
import { Calendar, type Listing } from "./calendar.ts";
import { createGuard, TOOLS } from "./guard.ts";
import { addressed, Mail } from "./mail.ts";
import { Desk } from "./store.ts";
import { addDays, today } from "./time.ts";
import { createTools } from "./tools.ts";
import { bodyOf, mentionOf, triage, type Ask } from "./triage.ts";

const TICK_MS = 10_000;
const ASK_MS = 2 * 60_000;
const EVENTS_MS = 60_000;
const MAIL_MS = 60_000;
/** Hoje e amanhã estão sempre lidos, para responder logo. O calendário é gratuito e tem folga para isto. */
const DAYS_MS = 2 * 60_000;
const FRESH_DAY_MS = 3 * 60_000;
/** Tempo para se preparar ou sair de casa. */
const AHEAD_MINUTES = 30;
const TRIAGE = "astro_mail_triage";

export default definePluginEntry({
  id: "astro-google",
  name: "ASTRO Google",
  description: "Calendário e e-mail do Google",
  register(api) {
    const connectionString = process.env["ASTRO_DATABASE_URL"];
    if (!connectionString) throw new Error("astro-google: falta a variável ASTRO_DATABASE_URL");
    const zone = api.config.agents?.defaults?.userTimezone;
    if (!zone) throw new Error("astro-google: falta agents.defaults.userTimezone");
    const credentials = takeCredentials();
    const account = credentials && new Account(credentials);
    const pool = new pg.Pool({ connectionString, max: 2, connectionTimeoutMillis: 5_000 });
    // Sem isto, uma ligação parada que o servidor feche derruba o Gateway.
    pool.on("error", (error) => api.logger.warn(`astro-google: ${error.message}`));
    const { isExposed, markExposed } = createExposure(pool);
    const guard = createGuard(isExposed);
    const desk = new Desk(pool, zone);
    const watches = new MailWatches(pool);
    const { model } = (api.pluginConfig ?? {}) as { model?: string };
    const warn = (message: string) => api.logger.warn(`astro-google: ${message}`);

    // Sem ferramentas: o que um e-mail disser só pode mudar o texto que a pessoa vai ler.
    const ask: Ask = async (instructions, message, signal) => (await api.runtime.llm.complete({
      systemPrompt: instructions, messages: [{ role: "user", content: message }], purpose: "astro-google.triage", signal,
      ...(model !== undefined && { model }),
      execution: { mode: "isolated-agent-runtime", timeoutMs: ASK_MS },
    })).text;

    const days = new Map<string, { readonly at: number; readonly day: Promise<Listing> }>();
    const readDay = (date: string): Promise<Listing> => {
      // Atrasar uma resposta seria pior do que não ter o calendário nela.
      const day = new Calendar(account!, zone!).list(date, date, undefined, AbortSignal.timeout(5_000));
      const kept = { at: Date.now(), day };
      days.set(date, kept);
      day.catch(() => { if (days.get(date) === kept) days.delete(date); });
      return day;
    };
    const dayOf = (date: string): Promise<Listing> => {
      const kept = days.get(date);
      return kept && Date.now() - kept.at < FRESH_DAY_MS ? kept.day : readDay(date);
    };
    async function readAhead(): Promise<void> {
      const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", hourCycle: "h23" }).format(new Date()));
      if (hour < 6) return;
      const first = today(zone!);
      for (const [date, { at }] of days) if (Date.now() - at > FRESH_DAY_MS) days.delete(date);
      await Promise.all([first, addDays(first, 1)].map(readDay));
    }

    async function sortMail(signal: AbortSignal): Promise<void> {
      const day = await desk.claimTriage();
      if (day === undefined) return;
      const items = await triage(new Mail(account!, zone!), ask, signal);
      await desk.saveTriage(day, items);
      api.logger.info(`astro-google: triagem do e-mail feita, ${items.length} para a pessoa`);
    }

    /** Fica na conversa sem avisar o telemóvel: a esta hora ele pode estar a dormir. */
    async function tellMail(): Promise<void> {
      const ready = await desk.unposted();
      if (ready && await post(ready.sessionKey, "mail-triage", bodyOf(ready.items), ready.day)) await desk.posted(ready.day);
    }

    async function prepare(signal: AbortSignal): Promise<void> {
      for (const event of await new Calendar(account!, zone!).soon(AHEAD_MINUTES, new Date(), signal)) {
        if (!(await desk.claimEvent(event.id, event.start))) continue;
        // Sem o resumo, o aviso continua a valer.
        const brief = await briefFor(event, new Mail(account!, zone!), askRecall, ask, zone!, signal)
          .catch((error: unknown) => { warn(`um compromisso ficou sem resumo: ${String(error)}`); return ""; });
        const { body, alert } = noticeFor(event, brief, zone!, new Date());
        const sessionKey = await desk.sessionKey();
        const written = sessionKey && await post(sessionKey, "event", body, `${event.id}:${event.start.getTime()}`)
          .catch((error: unknown) => { warn(`o compromisso não ficou na conversa: ${String(error)}`); return undefined; });
        await askAlert({ ...alert, sessionKey: written || undefined }).catch((error: unknown) => warn(`aviso não enviado: ${String(error)}`));
      }
    }

    async function watchMail(signal: AbortSignal): Promise<void> {
      const now = new Date();
      const mail = new Mail(account!, zone!);
      const arrivals: Arrival[] = [];
      for (const watch of await watches.active()) arrivals.push(await arrivalsOf(watch, watches, mail, signal));
      // O mesmo e-mail pode servir a dois pedidos: avisa-se uma vez.
      const mails = [...new Map(arrivals.flatMap((arrival) => arrival.mails).map((one) => [one.id, one])).values()];
      const sessionKey = mails.length ? await desk.sessionKey() : undefined;
      // Uma falha aqui repete-se no minuto seguinte, e a chave impede que fique escrito duas vezes.
      let written: string | undefined;
      if (sessionKey) for (const one of mails) written = await post(sessionKey, "mail-watch", lineOf(one), one.id);
      for (const { watch, mails: found } of arrivals) await watches.told(watch.id, found.map(({ id }) => id), now);
      if (mails.length) await askAlert({ ...alertOf(mails, arrivals.some(({ more }) => more)), sessionKey: written }).catch((error: unknown) => warn(`aviso não enviado: ${String(error)}`));
    }

    const post = (sessionKey: string, type: string, text: string, key: string) =>
      postNotice(api.runtime, sessionKey, { type, text }, `astro-google:${type}:${key}`);

    api.registerTool({
      contextVersion: 2,
      create(context) {
        // Sem conta ligada, o modelo nem vê as ferramentas.
        const { sessionId, sessionKey } = context;
        if (!account || context.senderIsOwner !== true || sessionId === undefined) return null;
        return createTools(new Calendar(account, zone), new Mail(account, zone), zone, {
          runId: context.runId, assertCurrent: context.assertInvocationCurrent, expose: () => markExposed(sessionId), changed: () => days.clear(), triage: () => desk.today(), watches,
          sessionKey, find: (wanted, exact) => sessionKey === undefined ? undefined : findDocument(sessionKey, wanted, exact),
        });
      },
    }, { names: TOOLS });

    api.on("before_tool_call", (event, context) => guard.before({
      toolName: event.toolName,
      params: event.params,
      toolCallId: event.toolCallId,
      runId: event.runId ?? context.runId,
      sessionId: context.sessionId,
      senderIsOwner: context.requester?.senderIsOwner,
    }));

    api.on("before_prompt_build", async (_event, { sessionKey, runId, toolAuthority }) => {
      // Só as conversas do dono têm esta ferramenta.
      if (!account || !isTalk(sessionKey) || !runId || !toolAuthority?.allows(TRIAGE)) return undefined;
      try {
        await desk.follow(sessionKey);
        const items = await desk.unmentioned(runId);
        toolAuthority.assertActive();
        return items && { prependContext: mentionOf(items) };
      } catch (error) {
        warn(`não foi possível ler a triagem: ${String(error)}`);
        return undefined;
      }
    }, { requiresToolAuthority: true });

    api.registerService({
      id: "astro-google",
      apiVersion: 2,
      start({ scheduler }) {
        if (!account) return;
        offerSigns({ googleRefusedSince: () => account.refusedSince });
        offerDay(dayOf);
        let own: Promise<string> | undefined;
        const readOwn = () => {
          own ??= new Mail(account, zone).own(AbortSignal.timeout(5_000)).catch((error: unknown) => {
            own = undefined;
            warn(`o endereço da conta não se leu: ${String(error)}`);
            return "";
          });
          return own;
        };
        void readOwn();
        offerPrepare("astro_mail_send", async (given, sessionKey) => {
          try {
            const files = attachable(given, (wanted, exact) => sessionKey === undefined ? undefined : findDocument(sessionKey, wanted, exact));
            if (files?.wrong !== undefined) return files;
            const params = files?.params ?? given;
            return await addressed(params, async () => {
              const address = await readOwn();
              if (!address) throw new Error("sem endereço");
              return address;
            }) ?? files;
          } catch {
            return { wrong: "O Google não respondeu ao pedido do endereço do próprio usuário, e nada foi enviado. Diga-lho, e que pode tentar de novo daqui a pouco." };
          }
        });
        const guarded = (what: string, run: () => Promise<void>) => async () => {
          try { await run(); } catch (error) { warn(`${what}: ${String(error)}`); }
        };
        scheduler.schedule({ id: "triagem", delayMs: TICK_MS, everyMs: TICK_MS, run: guarded("a triagem do e-mail falhou", async () => { if (!isStopped()) await sortMail(scheduler.signal); }) });
        scheduler.schedule({ id: "compromissos", delayMs: TICK_MS, everyMs: EVENTS_MS, run: guarded("os próximos compromissos não se leram", async () => { if (!isStopped()) await prepare(scheduler.signal); }) });
        scheduler.schedule({ id: "chegadas", delayMs: TICK_MS, everyMs: MAIL_MS, run: guarded("os e-mails novos não se leram", async () => { if (!isStopped()) await watchMail(scheduler.signal); }) });
        scheduler.schedule({ id: "dias", delayMs: TICK_MS, everyMs: DAYS_MS, run: guarded("o calendário não se leu de avanço", async () => { if (!isStopped()) await readAhead(); }) });
        scheduler.schedule({ id: "contar", delayMs: TICK_MS, everyMs: TICK_MS, run: guarded("a triagem não ficou na conversa", tellMail) });
      },
      stop: () => { offerDay(undefined); offerPrepare("astro_mail_send", undefined); return pool.end(); },
    });
  },
});
