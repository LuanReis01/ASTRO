import { createExposure } from "@astro/memory/exposure";
import { offerSigns } from "@astro/openclaw-watch/signs";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import pg from "pg";
import { Account, takeCredentials } from "./account.ts";
import { offerDay } from "./bridge.ts";
import { Calendar } from "./calendar.ts";
import { createGuard, TOOLS } from "./guard.ts";
import { Mail } from "./mail.ts";
import { createTools } from "./tools.ts";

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

    api.registerTool({
      contextVersion: 2,
      create(context) {
        // Sem conta ligada, o modelo nem vê as ferramentas.
        const { sessionId } = context;
        if (!account || context.senderIsOwner !== true || sessionId === undefined) return null;
        return createTools(new Calendar(account, zone), new Mail(account, zone), zone, {
          runId: context.runId, assertCurrent: context.assertInvocationCurrent, expose: () => markExposed(sessionId),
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

    api.registerService({
      id: "astro-google",
      start() {
        if (!account) return;
        offerSigns({ googleRefusedSince: () => account.refusedSince });
        const calendar = new Calendar(account, zone);
        // Atrasar a primeira resposta do dia seria pior do que não ter o calendário nela.
        offerDay((date) => calendar.list(date, date, undefined, AbortSignal.timeout(5_000)));
      },
      stop: () => { offerDay(undefined); return pool.end(); },
    });
  },
});
