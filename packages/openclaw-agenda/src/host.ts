import { askRecall } from "@astro/memory/bridge";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import type { Alert } from "./alerts.ts";
import type { Context } from "./context.ts";
import type { Host } from "./deliver.ts";
import { isTask, TASK_MARK } from "./guard.ts";

const WORK_MS = 5 * 60_000;
const BRIEF = "Esta é uma tarefa que o usuário agendou e que você está cumprindo agora, sem ninguém na conversa. "
  + "Não faça perguntas nem prometa nada para depois: entregue o resultado. Se faltar uma ferramenta, diga em uma frase o que não deu para fazer.";

export interface HostOptions {
  isExposed(sessionId: string): Promise<boolean>;
  /** O que uma tarefa deve saber antes de começar. */
  context(): Promise<Context>;
  alert(alert: Alert): Promise<unknown>;
}

const agentOf = (sessionKey: string) => sessionKey.split(":")[1] ?? "main";

export function createHost(api: OpenClawPluginApi, { isExposed, context, alert }: HostOptions): Host & { saw(sessionKey?: string, sessionId?: string): void } {
  const { subagent, system } = api.runtime;
  /** As conversas das tarefas a correr, para saber se leram conteúdo externo. */
  const running = new Map<string, string | undefined>();

  return {
    warn: (message) => api.logger.warn(`astro-agenda: ${message}`),
    saw(sessionKey, sessionId) { if (isTask(sessionKey)) running.set(sessionKey!, sessionId); },

    alert,

    async post(notice, body) {
      const generation = await system.captureSessionGeneration({ agentId: agentOf(notice.sessionKey), sessionKey: notice.sessionKey });
      if (!generation) return undefined;
      const result = await system.postSessionNotice({
        generation, notice: { type: notice.kind, text: body, data: {} }, idempotencyKey: `astro-agenda:${notice.id}`,
      });
      if (result.status === "failed") throw new Error(String(result.error));
      return result.status === "posted" ? notice.sessionKey : undefined;
    },

    async work(notice, signal) {
      const wanted = `agent:${agentOf(notice.sessionKey)}${TASK_MARK}${notice.id}-${notice.attempts}`;
      const known = await askRecall(notice.content).catch((error: unknown) => {
        api.logger.warn(`astro-agenda: tarefa sem memória: ${String(error)}`);
        return undefined;
      });
      const today = await context();
      const extraSystemPrompt = [BRIEF, today.text, known].filter(Boolean).join("\n\n");
      const { runId, sessionKey = wanted } = await subagent.run({
        sessionKey: wanted, message: notice.content, extraSystemPrompt, deliver: false, idempotencyKey: `astro-agenda:${notice.id}:${notice.attempts}`,
      });
      try {
        const run = await Promise.race([subagent.waitForRun({ runId, timeoutMs: WORK_MS }), aborted(signal)]);
        if (run.status !== "ok") throw new Error(run.error ?? `terminou em ${run.status}`);
        const { messages } = await subagent.getSessionMessages({ sessionKey, limit: 20 });
        const text = answerOf(messages);
        if (!text) throw new Error("não houve resposta");
        const sessionId = running.get(sessionKey);
        return { text, external: today.external || running.has(sessionKey) && (sessionId === undefined || await isExposed(sessionId)) };
      } finally {
        running.delete(sessionKey);
        await subagent.deleteSession({ sessionKey }).catch((error: unknown) => api.logger.warn(`astro-agenda: ${String(error)}`));
      }
    },
  };
}

/** Para o Gateway poder parar sem esperar por uma tarefa. */
const aborted = (signal: AbortSignal) =>
  new Promise<never>((_, fail) => signal.addEventListener("abort", () => fail(new Error("o ASTRO está a parar")), { once: true }));

/** O texto da última mensagem do ASTRO. */
export function answerOf(messages: readonly unknown[]): string {
  const last = messages.findLast((m) => (m as { role?: unknown }).role === "assistant") as { content?: unknown } | undefined;
  const content = last?.content;
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return content.flatMap((b: { type?: unknown; text?: unknown }) => (b.type === "text" && typeof b.text === "string" ? [b.text] : [])).join("\n\n").trim();
}
