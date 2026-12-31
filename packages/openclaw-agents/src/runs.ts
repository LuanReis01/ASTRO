import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { Agent } from "@astro/policy";
import { askPlan, BACKGROUND } from "@astro/openclaw-models/bridge";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import type { Job } from "./box/protocol.ts";
import { Seen } from "./links.ts";
import type { TextFile } from "./workshop.ts";

/** Quanto se espera por um agente. Quem pediu está à espera da resposta. */
const WORK_MS: Readonly<Partial<Record<Agent, number>>> = { pesquisa: 5 * 60_000, documentos: 5 * 60_000, programacao: 6 * 60_000 };
const DEFAULT_MS = 3 * 60_000;
/** Dois pedidos em segundo plano, que num debate são dois agentes cada, e um trabalho longo. */
const MOST_AT_ONCE = 5;
const LONGEST_REPORT = 20_000;

/** Os documentos que se entregam a um agente, e a conversa a que pertencem. */
export interface Handed {
  readonly sessionKey: string;
  readonly ids: readonly string[];
}

/** O que um agente já fez neste trabalho. */
export interface Run {
  readonly agent: Agent;
  readonly seen: Seen;
  readonly calls: Map<string, number>;
  readonly documents?: Handed | undefined;
  /** O texto das páginas lidas, por endereço, para se confirmarem as citações. */
  readonly texts: Map<string, string>;
  /** Só pensa: não pesquisa nem abre páginas. */
  readonly offline: boolean;
  /** Quantas vezes já usou uma ferramenta, e quantas pode usar ao todo. */
  turns: number;
  readonly most?: number | undefined;
  /** O que os programas deste trabalho podem ler. */
  readonly files?: readonly TextFile[] | undefined;
  /** O último programa que correu até ao fim sem erros. */
  program?: Job | undefined;
  /** O que ele escreveu. */
  printed?: string | undefined;
}

export interface Order {
  readonly agent: Agent;
  readonly task: string;
  /** O que ele precisa de saber além do pedido. */
  readonly brief: string;
  /** Os endereços que a pessoa escreveu. */
  readonly links?: readonly string[];
  readonly documents?: Handed | undefined;
  readonly files?: readonly TextFile[] | undefined;
  readonly offline?: boolean;
  /** Quantas ferramentas pode usar, quando há alguém à espera. */
  readonly most?: number;
  /** Pensa menos antes de responder. */
  readonly hurried?: boolean;
  /** Quanto se espera, se não for o costume. */
  readonly timeMs?: number;
  readonly signal?: AbortSignal | undefined;
  /** Ninguém está à espera: conta para o máximo por dia do plano Pro. */
  readonly background?: boolean;
  /** O que se junta ao pedido antes de o agente começar. */
  readonly prepare?: (run: Run, signal: AbortSignal) => Promise<string | undefined>;
}

/** O agente passou do tempo dele. */
export class Late extends Error {}

interface Log {
  info(message: string): void;
  warn(message: string): void;
}
type Subagent = OpenClawPluginApi["runtime"]["subagent"];

/** Entrega trabalhos aos agentes. Cada um corre numa conversa nova, que se apaga no fim. */
export class Runs {
  readonly #active = new Map<string, Run>();
  readonly #subagent: Subagent;
  readonly #log: Log;
  readonly #hurry: (sessionKey: string, agent: Agent) => Promise<void>;
  #outside: (<T>(work: () => T) => T) | undefined;

  /** `hurry` prepara a conversa nova para o modelo pensar menos. */
  constructor(subagent: Subagent, log: Log, hurry: (sessionKey: string, agent: Agent) => Promise<void> = async () => {}) {
    this.#hurry = hurry;
    this.#subagent = subagent;
    this.#log = log;
  }

  /**
   * Chama-se ao arrancar o serviço. Os agentes correm em nome do plugin, e não da mensagem em curso:
   * não herdam a autoridade do dono, e podem ser parados depois de ele interromper a resposta.
   */
  open(): void { this.#outside = AsyncLocalStorage.snapshot(); }

  of(sessionKey: string | undefined): Run | undefined { return this.#active.get(sessionKey ?? ""); }

  /** `spent` é o que gastou do Claude, em tokens equivalentes. */
  work(order: Order): Promise<{ report: string; run: Run; spent: number }> {
    if (!this.#outside) throw new Error("Os agentes ainda estão começando. Tente de novo.");
    return this.#outside(() => this.#work(order));
  }

  async #work({ agent, task, brief, links, documents, files, signal, prepare, most, hurried, offline = false, timeMs = WORK_MS[agent] ?? DEFAULT_MS, background = false }: Order): Promise<{ report: string; run: Run; spent: number }> {
    if (this.#active.size >= MOST_AT_ONCE) throw new Error("Já há agentes demais trabalhando. Espere que um termine.");
    const sessionKey = `agent:${agent}${background ? BACKGROUND : ":subagent:astro-"}${randomUUID()}`;
    const run: Run = { agent, seen: new Seen(links), calls: new Map(), documents, files, texts: new Map(), offline, turns: 0, most };
    this.#active.set(sessionKey, run);
    const stop = AbortSignal.any([AbortSignal.timeout(timeMs), ...(signal ? [signal] : [])]);
    const start = Date.now();
    let end = "falhou";
    let prepared = "";
    try {
      // Se falhar, a pesquisa só demora mais.
      if (hurried) await this.#hurry(sessionKey, agent).catch((error: unknown) => this.#log.warn(`esforço por mudar: ${String(error)}`));
      const ready = prepare && await Promise.race([prepare(run, stop), stopped(stop, signal)]);
      if (ready) prepared = `, preparado em ${((Date.now() - start) / 1000).toFixed(1)} s`;
      const { runId } = await this.#subagent.run({
        sessionKey, message: ready ? `${task}\n\n${ready}` : task, extraSystemPrompt: brief, deliver: false, idempotencyKey: sessionKey,
      });
      const result = await Promise.race([this.#subagent.waitForRun({ runId, timeoutMs: timeMs }), stopped(stop, signal)]);
      if (result.status === "timeout") throw new Late("O agente demorou demais e foi parado.");
      if (result.status !== "ok") throw new Error(`O agente não terminou: ${result.error ?? result.status}`);
      const { messages } = await this.#subagent.getSessionMessages({ sessionKey, limit: 20 });
      const report = answerOf(messages);
      if (!report) throw new Error("O agente terminou sem responder.");
      end = "terminou";
      return { report: report.slice(0, LONGEST_REPORT), run, spent: await askPlan()?.spent(sessionKey) ?? 0 };
    } finally {
      this.#active.delete(sessionKey);
      // A conversa apaga-se: isto é o que fica para saber que o agente trabalhou, sem o que se pediu.
      const used = [...run.calls].map(([tool, count]) => `${count} ${tool === "pages" ? "páginas pedidas" : tool}`).join(", ") || "sem ferramentas";
      this.#log.info(`${agent} ${end} em ${Math.round((Date.now() - start) / 1000)} s: ${used}${agent === "pesquisa" ? `, ${run.seen.opened.size} páginas lidas${prepared}` : ""}`);
      // Apagar a conversa também para o agente, se ainda estiver a trabalhar.
      await this.#subagent.deleteSession({ sessionKey }).catch((error: unknown) => this.#log.warn(`conversa de um agente por apagar: ${String(error)}`));
    }
  }
}

const stopped = (stop: AbortSignal, asked: AbortSignal | undefined) =>
  new Promise<never>((_, fail) => {
    const end = () => fail(asked?.aborted ? new Error("O pedido foi interrompido.") : new Late("O agente demorou demais e foi parado."));
    if (stop.aborted) end();
    else stop.addEventListener("abort", end, { once: true });
  });

/** O texto da última mensagem do agente. */
export function answerOf(messages: readonly unknown[]): string {
  const last = messages.findLast((m) => (m as { role?: unknown }).role === "assistant") as { content?: unknown; stopReason?: unknown } | undefined;
  if (last?.stopReason === "error") return "";
  const content = last?.content;
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return content.flatMap((b: { type?: unknown; text?: unknown }) => (b.type === "text" && typeof b.text === "string" ? [b.text] : [])).join("\n\n").trim();
}
