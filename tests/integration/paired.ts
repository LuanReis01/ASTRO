import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GatewayClient } from "openclaw/plugin-sdk/gateway-runtime";
import type { Gateway } from "./gateway.ts";

export interface Approval {
  readonly pluginId: string;
  readonly title: string;
  readonly description: string;
  readonly severity?: string;
  readonly toolCallId?: string;
}

export interface Attachment {
  readonly type: "file";
  readonly mimeType: string;
  readonly fileName: string;
  /** Em base64. */
  readonly content: string;
}

export interface Paired {
  /** Envia uma mensagem e espera pelo fim da resposta. */
  say(session: string, message: string, attachments?: readonly Attachment[]): Promise<void>;
  /** O identificador que o próximo say vai usar nesta conversa. */
  nextId(session: string): string;
  /** Apaga uma conversa. */
  forget(session: string): Promise<void>;
  /** Um pedido direto ao Gateway. */
  request(method: string, params: Record<string, unknown>): Promise<unknown>;
  /** Pedidos de aprovação mostrados neste dispositivo. */
  readonly approvals: Approval[];
  /** As notícias que uma página aberta diria em voz alta. */
  readonly news: Array<{ readonly id: string; readonly text: string }>;
  close(): void;
}

/** O PIN dos testes. O primeiro dispositivo que precisar dele cria-o. */
export const PIN = "482913";
const LIMITED = ["operator.read", "operator.write", "operator.approvals"];

// Os ids não se podem repetir quando se volta a ligar ao mesmo Gateway.
let turns = 0;
const turnId = (turn: number, session: string) => `turno-${process.pid}-${turn}-${session}`;

/** Liga-se ao Gateway como uma aplicação, com acesso total ou limitado, e responde sempre o mesmo às aprovações, com o PIN se for preciso. */
export async function pair(
  gw: Gateway,
  options: { readonly limited?: boolean; readonly answer?: "allow-once" | "deny"; readonly phone?: boolean; readonly pin?: false } = {},
): Promise<Paired> {
  const home = mkdtempSync(join(tmpdir(), "astro-app-"));
  const approvals: Approval[] = [];
  const news: Array<{ id: string; text: string }> = [];
  const finished = new Map<string, () => void>();
  let failure: unknown;

  const client = await new Promise<GatewayClient>((ok, fail) => {
    const connection: GatewayClient = new GatewayClient({
      url: `ws://127.0.0.1:${gw.port}`,
      token: gw.token,
      role: "operator",
      scopes: options.limited ? LIMITED : [...LIMITED, "operator.admin"],
      clientName: options.phone ? "openclaw-ios" : "cli",
      mode: options.phone ? "ui" : "cli",
      caps: ["approvals"],
      env: { ...process.env, HOME: home, OPENCLAW_STATE_DIR: join(home, "state") },
      onHelloOk: () => ok(connection),
      onConnectError: fail,
      onEvent: ({ event, payload }) => {
        const data = payload as { id: string; request: Approval; runId: string; state: string };
        if (event === "plugin.approval.requested") {
          approvals.push(data.request);
          const answer = async () => {
            if (options.answer === "allow-once" && options.pin !== false && data.request.severity === "critical") {
              await connection.request("astro.safety.pin", { pin: PIN, current: PIN });
              await connection.request("astro.approval.unlock", { toolCallId: data.request.toolCallId, pin: PIN });
            }
            await connection.request("plugin.approval.resolve", { id: data.id, decision: options.answer ?? "deny" });
          };
          answer()
            .catch((error: unknown) => { failure = error; });
        }
        if (event === "plugin.astro-agenda.spoken") news.push(payload as { id: string; text: string });
        if (event === "chat" && ["final", "error", "aborted"].includes(data.state)) finished.get(data.runId)?.();
      },
    });
    connection.start();
  });

  return {
    approvals,
    news,
    nextId: (session) => turnId(turns + 1, session),
    request: (method, params) => client.request(method, params),
    async forget(session) {
      for (let tries = 0; ; tries++) {
        // Logo a seguir a uma resposta, o OpenClaw ainda está a fechá-la e pede para repetir.
        try { await client.request("sessions.delete", { key: `agent:main:${session}` }); return; } catch (error) {
          if (tries === 20 || !/changed before deletion/.test(String(error))) throw error;
          await new Promise((ok) => setTimeout(ok, 250));
        }
      }
    },
    async say(session, message, attachments = []) {
      const runId = turnId(++turns, session);
      const done = new Promise<void>((ok, fail) => {
        const timer = setTimeout(() => fail(new Error("o agente não respondeu a tempo")), 40_000);
        finished.set(runId, () => { clearTimeout(timer); ok(); });
      });
      await client.request("chat.send", { sessionKey: `agent:main:${session}`, idempotencyKey: runId, message, ...(attachments.length ? { attachments } : {}) });
      await done;
      if (failure) throw failure;
    },
    close() {
      client.stop();
      rmSync(home, { recursive: true, force: true });
    },
  };
}
