import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
export const CLAUDE = join(ROOT, `node_modules/@anthropic-ai/claude-code-linux-${process.arch}/claude`);

export interface ClaudeRequest {
  readonly model: string;
  readonly body: string;
  readonly tools: string[];
}
interface Block { readonly type: string; readonly text?: string }
interface Body {
  readonly model: string;
  readonly stream?: boolean;
  readonly tools?: Array<{ name: string }>;
  readonly messages: Array<{ role: string; content: string | Block[] }>;
}

const MARK = "PASSOS:";
const rehearsed = new Map<string, { steps: ReadonlyArray<{ tool: string; args: object }>; report: string; waitMs: number }>();

/** Combina o que faz e o que responde um agente a quem se entrega este pedido (ver rehearse, em fake-model.ts). */
export function rehearseClaude(task: string, report: string, steps: ReadonlyArray<{ tool: string; args: object }> = [], waitMs = 0): string {
  rehearsed.set(task, { steps, report, waitMs });
  return task;
}

const texts = (content: string | Block[]) =>
  typeof content === "string" ? [content] : content.map((b) => b.text ?? "");

const planHeaders = ({ hours, week, resetsAt }: { hours: number; week: number; resetsAt: number }) => ({
  "anthropic-ratelimit-unified-status": "allowed", "anthropic-ratelimit-unified-representative-claim": "five_hour", "anthropic-ratelimit-unified-reset": `${resetsAt}`,
  "anthropic-ratelimit-unified-5h-status": "allowed", "anthropic-ratelimit-unified-5h-utilization": `${hours / 100}`, "anthropic-ratelimit-unified-5h-reset": `${resetsAt}`,
  "anthropic-ratelimit-unified-7d-status": "allowed", "anthropic-ratelimit-unified-7d-utilization": `${week / 100}`, "anthropic-ratelimit-unified-7d-reset": `${resetsAt + 86_400}`,
});

/** API da Anthropic que segue o guião da mensagem (ver script, em fake-model.ts). */
export async function startFakeClaude() {
  const requests: ClaudeRequest[] = [];
  let limit: string | undefined;
  let plan: { hours: number; week: number; resetsAt: number } | undefined;
  let readings = 0;
  let calls = 0;
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d)).on("end", () => {
      const path = (req.url ?? "").split("?")[0];
      if (path !== "/v1/messages") { res.writeHead(404, { "content-type": "application/json" }).end("{}"); return; }
      const body = JSON.parse(raw) as Body;
      // As leituras do plano não são trabalho: contam-se à parte.
      if (raw.includes("Leitura do plano")) readings++;
      else requests.push({ model: body.model, body: raw, tools: (body.tools ?? []).map((t) => t.name) });
      if (limit) {
        res.writeHead(429, { "content-type": "application/json", "x-should-retry": "false" });
        res.end(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: limit } }));
        return;
      }
      const asked = body.messages.findLastIndex((m) => m.role === "user" && texts(m.content).some((t) => t.includes(MARK)));
      const handed = asked < 0 ? [...rehearsed].find(([task]) => body.messages.some((m) => m.role === "user" && texts(m.content).some((t) => t.includes(task))))?.[1] : undefined;
      const steps = handed ? handed.steps : asked < 0 ? [] : JSON.parse(texts(body.messages[asked]!.content).join("\n").split(MARK)[1]!) as Array<{ tool: string; args: object }>;
      const done = body.messages.slice(asked + 1).flatMap((m) => typeof m.content === "string" ? [] : m.content)
        .filter((b) => b.type === "tool_result").length;
      const step = steps[done];
      const block = step
        ? { type: "tool_use", id: `toolu_${++calls}`, name: step.tool, input: {} }
        : { type: "text", text: "" };
      const delta = step
        ? { type: "input_json_delta", partial_json: JSON.stringify(step.args) }
        : { type: "text_delta", text: handed?.report ?? "feito pelo Claude" };
      const events = [
        { type: "message_start", message: { id: `msg_${requests.length}`, type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } },
        { type: "content_block_start", index: 0, content_block: block },
        { type: "content_block_delta", index: 0, delta },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: step ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 5 } },
        { type: "message_stop" },
      ];
      res.writeHead(200, { "content-type": "text/event-stream", ...(plan && planHeaders(plan)) });
      const send = () => res.end(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""));
      setTimeout(send, handed?.waitMs ?? 0);
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));

  // O OpenClaw limpa do ambiente tudo o que mude a conta ou o servidor do Claude Code.
  // Este invólucro volta a pô-lo, só para os testes; o resto é o programa real. Com uma sessão, e não uma chave,
  // porque só assim o Claude Code fala do plano.
  const bin = mkdtempSync(join(tmpdir(), "astro-claude-"));
  if (!existsSync(CLAUDE)) throw new Error(`Falta o Claude Code em ${CLAUDE}`);
  writeFileSync(join(bin, "claude"), `#!/bin/sh
export ANTHROPIC_BASE_URL=http://127.0.0.1:${(server.address() as AddressInfo).port} CLAUDE_CODE_OAUTH_TOKEN=falso
export CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 CLAUDE_CODE_TMPDIR=${tmpdir()}
exec "${CLAUDE}" "$@"
`);
  chmodSync(join(bin, "claude"), 0o755);

  return {
    requests,
    /** O que a Anthropic passa a dizer do plano, em percentagem. Recomeça daqui a uma hora. */
    plan(hours: number, week: number) { plan = { hours, week, resetsAt: Math.floor(Date.now() / 1000) + 3600 }; },
    readings: () => readings,
    path: `${bin}:${process.env["PATH"]}`,
    /** A partir daqui recusa tudo, como quando o plano chega ao limite. */
    exhaust(message?: string) { limit = message; },
    async stop() {
      server.closeAllConnections();
      await new Promise((ok) => server.close(ok));
      rmSync(bin, { recursive: true, force: true });
    },
  };
}

/** A configuração que "sudo astro modelo" escreve na VM para estas contas. */
export function accountsConfig(workersAiUrl: string, ...accounts: string[]): Record<string, any> {
  const config = JSON.parse(execFileSync("bash", ["-c", '. infra/host/modelos.sh; modelos_config conta "$@"', "x", ...accounts], { cwd: ROOT, encoding: "utf8" }));
  if (config.models) config.models.providers["workers-ai"].baseUrl = workersAiUrl;
  return config;
}
