import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GatewayClient } from "openclaw/plugin-sdk/gateway-runtime";
import type { Gateway } from "./gateway.ts";

/** Uma imagem JPEG de um ponto. */
export const JPEG = "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";

const COMMANDS = ["screen.snapshot", "screen.record", "system.run", "camera.snap", "file.fetch"];

/** Faz de OpenClaw Companion: liga-se como PC, é aprovado na VM e responde com uma imagem. */
export async function connectPc(gw: Gateway) {
  const home = mkdtempSync(join(tmpdir(), "astro-pc-"));
  const asked: Array<{ readonly command: string; readonly params: unknown }> = [];
  let hello = () => {};
  const ready = new Promise<void>((ok) => { hello = ok; });
  const client: GatewayClient = new GatewayClient({
    url: `ws://127.0.0.1:${gw.port}`, token: gw.token, role: "node", scopes: [],
    clientName: "node-host", mode: "node", platform: "windows", clientDisplayName: "PC de teste",
    caps: ["screen", "system", "camera"], commands: COMMANDS,
    env: { ...process.env, HOME: home, OPENCLAW_STATE_DIR: join(home, "state") },
    onHelloOk: () => hello(),
    onEvent: ({ event, payload }) => {
      if (event !== "node.invoke.request") return;
      const { id, nodeId, command, paramsJSON } = payload as { id: string; nodeId: string; command: string; paramsJSON?: string };
      asked.push({ command, params: JSON.parse(paramsJSON ?? "{}") });
      void client.request("node.invoke.result", { id, nodeId, ok: true, payloadJSON: JSON.stringify({ format: "jpeg", width: 1, height: 1, base64: JPEG }) });
    },
  });
  client.start();
  const stop = () => { client.stop(); rmSync(home, { recursive: true, force: true }); };
  await ready;
  return { asked, stop };
}
