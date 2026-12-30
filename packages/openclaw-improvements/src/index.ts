import { createHash } from "node:crypto";
import { createExposure } from "@astro/memory/exposure";
import { askAlert } from "@astro/openclaw-agenda/bridge";
import { postNotice } from "@astro/openclaw-agenda/post";
import { askPlan } from "@astro/openclaw-models/bridge";
import { answered, isMine, isStopped, isTalk, ownerAsked, personSaid } from "@astro/policy";
import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import pg from "pg";
import { fire, orderFor, takeTask } from "./handoff.ts";
import { research, type Page, type Web } from "./research.ts";
import { Improvements } from "./store.ts";
import { SETTLED } from "./settled.ts";
import { alertOf, bodyOf, deliveryOf, endedOf, learnedAlert, listOf } from "./tell.ts";
import { asksList, hintFor, readyHint, Talk } from "./talk.ts";
import { createTool, TOOL } from "./tools.ts";
import { offerAlert, offerHint, offerOf, resultOf, Updates } from "./update.ts";

const TICK_MS = 10_000;
const ASK_MS = 5 * 60_000;
const FETCH_MS = 15_000;
/** Um pedido raramente leva mais mensagens do que estas: o que quer, e "sim, registra". */
const MOST_SAID = 3;
const MOST_TALKS = 50;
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
    const improvements = new Improvements(pool, zone, SETTLED);
    const updates = new Updates(process.env["ASTRO_ATUALIZACAO"]);
    const { markExposed } = createExposure(pool);
    /** O que a pessoa disse há pouco em cada conversa. */
    const said = new Map<string, string[]>();
    const talk = new Talk();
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
      create({ senderIsOwner, sessionKey, sessionId, runId, assertInvocationCurrent }) {
        if (senderIsOwner !== true || sessionKey === undefined) return null;
        return [createTool(improvements, updates, {
          sessionKey, runId, assertCurrent: assertInvocationCurrent,
          said: () => said.get(sessionKey) ?? [],
          // Como um facto sobre ele: "mostre-me a câmera" não é uma ordem para criar nada, mas o pedido é dele.
          asked: (title) => ownerAsked({ sessionId, runId, texts: [title], order: false }),
          paused: () => askPlan()?.paused(),
          expose: async () => { if (sessionId) await markExposed(sessionId); },
        }, task !== undefined)];
      },
    }, { names: [TOOL] });

    // "Quais são as melhorias que estão à espera?": o modelo gratuito inventou três. Só ao dono, e só pela página.
    api.on("before_agent_reply", async ({ cleanedBody }, { sessionKey, sessionId, runId }) => {
      if (!sessionKey || !isMine(runId) || !asksList(cleanedBody)) return undefined;
      try {
        await improvements.follow(sessionKey);
        const open = await improvements.open();
        // Fica no histórico, e o texto das propostas vem de páginas.
        if (sessionId && open.some(({ asked }) => !asked)) await markExposed(sessionId);
        talk.about(sessionKey, cleanedBody);
        answered(sessionKey, "improvements", "a pessoa perguntou pelas melhorias e já viu a lista verdadeira. Para saber do que tratam, use list");
        return { handled: true, reply: { text: listOf(open) } };
      } catch (error) {
        // Fica para o modelo, que diz o que não conseguiu ler.
        warn(`a lista não se leu: ${String(error)}`);
        return undefined;
      }
    }, { eligibleTriggers: ["user"] });

    api.on("before_prompt_build", async (event, context) => {
      const { sessionKey, toolAuthority } = context;
      // Só as conversas do dono têm esta ferramenta.
      if (!sessionKey || !toolAuthority?.allows(TOOL)) return undefined;
      const heard = [...said.get(sessionKey) ?? [], personSaid(event, context)].filter(Boolean).slice(-MOST_SAID);
      said.delete(sessionKey);
      said.set(sessionKey, heard);
      if (said.size > MOST_TALKS) said.delete(said.keys().next().value!);
      try {
        if (isTalk(sessionKey)) await improvements.follow(sessionKey);
        const waiting = await improvements.waiting();
        toolAuthority.assertActive();
        const about = talk.about(sessionKey, event.currentUserMessage ?? event.prompt);
        const hint = hintFor(waiting, about);
        const update = isTalk(sessionKey) && (about || await updates.fresh()) ? await updates.ready() : undefined;
        const ready = isTalk(sessionKey) && personSaid(event, context) ? readyHint(await improvements.ready()) : undefined;
        const hints = [update && offerHint(update), ready, hint].filter(Boolean).join("\n");
        return hints ? { prependContext: hints } : undefined;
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
      if (!task || !(await improvements.hasDelivery())) return;
      // Construir gasta do plano como uma conversa grande, e ninguém está à espera dela já.
      if (await askPlan()?.pause()) return;
      const next = await improvements.claimDelivery();
      if (!next) return;
      const outcome = await fire(task, orderFor(next));
      await improvements.delivered(next.number, next.attempts, outcome);
      if (outcome.kind === "sent") api.logger.info(`astro-improvements: melhoria ${next.number} entregue`);
      else warn(`a melhoria ${next.number} não foi entregue: ${outcome.kind === "failed" ? outcome.why : "volto a tentar"}`);
    }

    /** Escreve na conversa, uma só vez. Sem nenhuma conversa ainda, espera pela primeira. */
    const post = async (sessionKey: string | null, text: string, key: string) =>
      sessionKey === null ? undefined : postNotice(api.runtime, sessionKey, { type: "improvements", text }, `astro-improvements:${key}`);

    async function tellUpdate(): Promise<void> {
      const result = await updates.untoldResult();
      if (result && await post(await improvements.where(), resultOf(result), `instalada:${result.version}:${result.at}`)) await updates.toldResult(result);
      const ready = await updates.untoldReady();
      const where = ready && await post(await improvements.where(), offerOf(ready), `pronta:${ready.version}`);
      if (!ready || !where) return;
      await updates.toldReady(ready);
      await askAlert(offerAlert(ready, where)).catch((error: unknown) => warn(`aviso não enviado: ${String(error)}`));
    }

    async function tell(): Promise<void> {
      const delivery = await improvements.untoldDelivery();
      if (delivery && await post(delivery.sessionKey, deliveryOf(delivery), `entrega:${delivery.number}:${delivery.at.getTime()}`)) {
        await improvements.toldDelivery(delivery.number);
      }
      const over = await improvements.untoldEnded();
      const where = over && await post(over.sessionKey, endedOf(over.ended), `fim:${createHash("sha256").update(JSON.stringify(over.ended)).digest("hex").slice(0, 16)}`);
      if (over && where) {
        await improvements.toldEnded(over.ended.map(({ number }) => number));
        const good = learnedAlert(over.ended, where);
        if (good) await askAlert(good).catch((error: unknown) => warn(`aviso não enviado: ${String(error)}`));
      }
      const news = await improvements.untold();
      const sessionKey = news && await post(news.sessionKey, bodyOf(news), news.id);
      if (!news || !sessionKey) return;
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
        scheduler.schedule({ id: "novidades", delayMs: TICK_MS, everyMs: TICK_MS, run: guarded("novidades", async () => { await improvements.prepare(); if (isStopped()) return; await search(scheduler.signal); }) });
        // À parte, para uma pesquisa demorada não atrasar o que já está pronto.
        scheduler.schedule({ id: "contar", delayMs: TICK_MS, everyMs: TICK_MS, run: guarded("contar", tell) });
        scheduler.schedule({ id: "atualizar", delayMs: TICK_MS, everyMs: TICK_MS, run: guarded("atualizar", tellUpdate) });
        scheduler.schedule({ id: "entregar", delayMs: TICK_MS, everyMs: TICK_MS, run: guarded("entregar", async () => { await improvements.prepare(); if (!isStopped()) await deliver(); }) });
      },
      stop: () => pool.end(),
    });
  },
});
