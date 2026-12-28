import { askAlert } from "@astro/openclaw-agenda/bridge";
import { isStopped } from "@astro/policy";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import pg from "pg";
import { fire, orderFor, takeTask } from "./handoff.ts";
import { research, type Page, type Web } from "./research.ts";
import { Improvements } from "./store.ts";
import { alertOf, bodyOf, deliveryOf } from "./tell.ts";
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
    const task = takeTask();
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
        ? [createTool(improvements, { sessionKey: context.sessionKey, runId: context.runId, assertCurrent: context.assertInvocationCurrent }, task !== undefined)]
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

    async function deliver(): Promise<void> {
      if (!task) return;
      const next = await improvements.claimDelivery();
      if (!next) return;
      const outcome = await fire(task, orderFor(next));
      await improvements.delivered(next.number, next.attempts, outcome);
      if (outcome.kind === "sent") api.logger.info(`astro-improvements: melhoria ${next.number} entregue`);
      else warn(`a melhoria ${next.number} não foi entregue: ${outcome.kind === "failed" ? outcome.why : "volto a tentar"}`);
    }

    /** Escreve na conversa, uma só vez. Falso se ainda não há onde escrever. */
    async function post(sessionKey: string | null, text: string, key: string): Promise<boolean> {
      // Sem nenhuma conversa ainda, espera pela primeira.
      if (sessionKey === null) return false;
      const { system } = api.runtime;
      const generation = await system.captureSessionGeneration({ agentId: sessionKey.split(":")[1] ?? "main", sessionKey });
      // A conversa foi apagada: a próxima em que ele falar toma o lugar dela.
      if (!generation) return false;
      const result = await system.postSessionNotice({ generation, notice: { type: "improvements", text, data: {} }, idempotencyKey: `astro-improvements:${key}` });
      if (result.status === "failed") throw new Error(String(result.error));
      return result.status === "posted";
    }

    async function tell(): Promise<void> {
      const delivery = await improvements.untoldDelivery();
      if (delivery && await post(delivery.sessionKey, deliveryOf(delivery), `entrega:${delivery.number}:${delivery.at.getTime()}`)) {
        await improvements.toldDelivery(delivery.number);
      }
      const news = await improvements.untold();
      if (!news || !await post(news.sessionKey, bodyOf(news), news.id)) return;
      await improvements.told(news.id);
      const alert = alertOf(news, news.sessionKey!);
      if (alert) await askAlert(alert).catch((error: unknown) => warn(`aviso não enviado: ${String(error)}`));
    }

    api.registerService({
      id: "astro-improvements",
      apiVersion: 2,
      start({ scheduler }) {
        const guarded = (what: string, run: () => Promise<void>) => async () => {
          try { await run(); } catch (error) { warn(`${what}: ${String(error)}`); }
        };
        scheduler.schedule({ id: "novidades", delayMs: TICK_MS, everyMs: TICK_MS, run: guarded("novidades", async () => { if (isStopped()) return; await improvements.prepare(); await search(scheduler.signal); }) });
        // À parte, para uma pesquisa demorada não atrasar o que já está pronto.
        scheduler.schedule({ id: "contar", delayMs: TICK_MS, everyMs: TICK_MS, run: guarded("contar", tell) });
        scheduler.schedule({ id: "entregar", delayMs: TICK_MS, everyMs: TICK_MS, run: guarded("entregar", async () => { if (!isStopped()) await deliver(); }) });
      },
      stop: () => pool.end(),
    });
  },
});
