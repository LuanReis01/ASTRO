import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GatewayClient } from "openclaw/plugin-sdk/gateway-runtime";
import type { Gateway } from "./gateway.ts";

export interface Approval {
  readonly pluginId: string;
  readonly title: string;
  readonly description: string;
}

export interface Paired {
  /** Envia uma mensagem e espera pelo fim da resposta. */
  say(session: string, message: string): Promise<void>;
  /** Pedidos de aprovação mostrados neste dispositivo. */
  readonly approvals: Approval[];
  request(method: string, params: object): Promise<unknown>;
  close(): void;
}

const LIMITED = ["operator.read", "operator.write", "operator.approvals"];

/** Liga-se ao Gateway como uma aplicação, com acesso total ou limitado, e responde sempre o mesmo às aprovações. */
export async function pair(
  gw: Gateway,
  options: { readonly limited?: boolean; readonly answer?: "allow-once" | "deny" } = {},
): Promise<Paired> {
  const home = mkdtempSync(join(tmpdir(), "astro-app-"));
  const approvals: Approval[] = [];
  const finished = new Map<string, () => void>();
  let failure: unknown;
  let turns = 0;

  const client = await new Promise<GatewayClient>((ok, fail) => {
    const connection: GatewayClient = new GatewayClient({
      url: `ws://127.0.0.1:${gw.port}`,
      token: gw.token,
      role: "operator",
      scopes: options.limited ? LIMITED : [...LIMITED, "operator.admin"],
      clientName: "cli",
      mode: "cli",
      caps: ["approvals"],
      env: { ...process.env, HOME: home, OPENCLAW_STATE_DIR: join(home, "state") },
      onHelloOk: () => ok(connection),
      onConnectError: fail,
      onEvent: ({ event, payload }) => {
        const data = payload as { id: string; request: Approval; runId: string; state: string };
        if (event === "plugin.approval.requested") {
          approvals.push(data.request);
          connection.request("plugin.approval.resolve", { id: data.id, decision: options.answer ?? "deny" })
            .catch((error: unknown) => { failure = error; });
        }
        if (event === "chat" && ["final", "error", "aborted"].includes(data.state)) finished.get(data.runId)?.();
      },
    });
    connection.start();
  });

  return {
    approvals,
    request: (method, params) => client.request(method, params),
    async say(session, message) {
      const runId = `turno-${process.pid}-${++turns}-${session}`;
      const done = new Promise<void>((ok, fail) => {
        const timer = setTimeout(() => fail(new Error("o agente não respondeu a tempo")), 40_000);
        finished.set(runId, () => { clearTimeout(timer); ok(); });
      });
      await client.request("chat.send", { sessionKey: `agent:main:${session}`, idempotencyKey: runId, message });
      await done;
      if (failure) throw failure;
    },
    close() {
      client.stop();
      rmSync(home, { recursive: true, force: true });
    },
  };
}
