import { askAlert } from "@astro/openclaw-agenda/bridge";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import pg from "pg";
import { research, type Page, type Web } from "./research.ts";
import { Improvements } from "./store.ts";
import { alertOf, bodyOf } from "./tell.ts";
import { createTool, TOOL } from "./tools.ts";

const TICK_MS = 10_000;
const ASK_MS = 5 * 60_000;
const FETCH_MS = 15_000;
const NOTHING = "Procurei novidades e, desta vez, não encontrei nada que valha a pena mudar.";

/** O texto que a pesquisa trouxe, seja qual for o nome que o fornecedor lhe dá. */
function pagesOf(result: Record<string, unknown>): Page[] {
  const { error, results } = result;
  if (error !== undefined || !Array.isArray(results)) throw new Error(`a pesquisa respondeu ${String(error ?? "sem resultados")}`);
  return results.flatMap((item: Record<string, unknown> | null) => {
    const { url, ...rest } = item ?? {};
    return typeof url === "string" ? [{ url, text: Object.values(rest).flat().filter((part) => typeof part === "string").join("\n") }] : [];
  });
}

export default definePluginEntry({
  id: "astro-improvements",
  name: "ASTRO Improvements",
  description: "Procura novidades, propõe melhorias ao ASTRO e guarda o que o dono decidiu",
  register(api) {
    const connectionString = process.env["ASTRO_DATABASE_URL"];
    if (!connectionString) throw new Error("astro-improvements: falta a variável ASTRO_DATABASE_URL");
    const zone = api.config.agents?.defaults?.userTimezone;
    if (!zone) throw new Error("astro-improvements: falta agents.defaults.userTimezone");
    const { model, registry = "https://registry.npmjs.org" } = (api.pluginConfig ?? {}) as { model?: string; registry?: string };
    const pool = new pg.Pool({ connectionString, max: 2, connectionTimeoutMillis: 5_000 });
    // Sem isto, uma ligação parada que o servidor feche derruba o Gateway.
    pool.on("error", (error) => api.logger.warn(`astro-improvements: ${error.message}`));
    const improvements = new Improvements(pool, zone);
    const warn = (message: string) => api.logger.warn(`astro-improvements: ${message}`);

    const web: Web = {
      warn,
      async search(query, signal) {
        const { result } = await api.runtime.webSearch.search({ config: api.config, args: { query, count: 5 }, signal });
        return pagesOf(result);
      },
      async versions(name, signal) {
        const response = await fetch(`${registry}/-/package/${name.replace("/", "%2F")}/dist-tags`,
          { signal: AbortSignal.any([signal, AbortSignal.timeout(FETCH_MS)]), redirect: "error" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.json() as Record<string, string>;
      },
      async ask(instructions, message, signal) {
        // Sem ferramentas: o que uma página disser só pode mudar o texto de uma proposta.
        const { text } = await api.runtime.llm.complete({
          systemPrompt: instructions, messages: [{ role: "user", content: message }], purpose: "astro-improvements.research", signal,
          ...(model !== undefined && { model }),
          execution: { mode: "isolated-agent-runtime", timeoutMs: ASK_MS },
        });
        return text;
      },
    };

    api.registerTool({
      contextVersion: 2,
      create: (context) => context.senderIsOwner === true && context.sessionKey !== undefined
        ? [createTool(improvements, { sessionKey: context.sessionKey, runId: context.runId, assertCurrent: context.assertInvocationCurrent })]
        : null,
    }, { names: [TOOL] });

    api.on("before_prompt_build", async (_event, context) => {
      const { sessionKey, toolAuthority } = context;
      // Só as conversas do dono têm esta ferramenta.
      if (!sessionKey || !toolAuthority?.allows(TOOL)) return undefined;
      try {
        await improvements.follow(sessionKey);
        const waiting = await improvements.waiting();
        toolAuthority.assertActive();
        // Só os números: o texto das propostas vem de fora e só entra se ele perguntar por elas.
        return waiting.length === 0 ? undefined
          : { prependContext: `Melhorias do ASTRO à espera da decisão do usuário: ${waiting.join(", ")}. Só fale delas se ele falar; use ${TOOL}.` };
      } catch (error) {
        warn(`não foi possível ler as propostas: ${String(error)}`);
        return undefined;
      }
    }, { requiresToolAuthority: true });

    async function search(signal: AbortSignal): Promise<void> {
      const attempt = await improvements.claim();
      if (attempt === undefined) return;
      try {
        const proposals = await research(web, await improvements.titles(), signal);
        await improvements.finish(proposals, proposals.length === 0 ? NOTHING : undefined);
        api.logger.info(`astro-improvements: pesquisa feita, ${proposals.length} propostas`);
      } catch (error) {
        warn(`a pesquisa de novidades falhou: ${String(error)}`);
        if (!signal.aborted) await improvements.fail(attempt);
      }
    }

    async function tell(): Promise<void> {
      const news = await improvements.untold();
      if (!news) return;
      const { sessionKey } = news;
      // Sem nenhuma conversa ainda, espera pela primeira.
      if (sessionKey === null) return;
      const { system } = api.runtime;
      const generation = await system.captureSessionGeneration({ agentId: sessionKey.split(":")[1] ?? "main", sessionKey });
      // A conversa foi apagada: a próxima em que ele falar toma o lugar dela.
      if (!generation) return;
      const result = await system.postSessionNotice({ generation, notice: { type: "improvements", text: bodyOf(news), data: {} }, idempotencyKey: `astro-improvements:${news.id}` });
      if (result.status === "failed") throw new Error(String(result.error));
      if (result.status !== "posted") return;
      await improvements.told(news.id);
      const alert = alertOf(news, sessionKey);
      if (alert) await askAlert(alert).catch((error: unknown) => warn(`aviso não enviado: ${String(error)}`));
    }

    api.registerService({
      id: "astro-improvements",
      apiVersion: 2,
      start({ scheduler }) {
        const guarded = (what: string, run: () => Promise<void>) => async () => {
          try { await run(); } catch (error) { warn(`${what}: ${String(error)}`); }
        };
        scheduler.schedule({ id: "novidades", delayMs: TICK_MS, everyMs: TICK_MS, run: guarded("novidades", async () => { await improvements.prepare(); await search(scheduler.signal); }) });
        // À parte, para uma pesquisa demorada não atrasar o que já está pronto.
        scheduler.schedule({ id: "contar", delayMs: TICK_MS, everyMs: TICK_MS, run: guarded("contar", tell) });
      },
      stop: () => pool.end(),
    });
  },
});
