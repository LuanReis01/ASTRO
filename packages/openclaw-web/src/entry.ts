import type { IncomingMessage, ServerResponse } from "node:http";
import { callGatewayFromCli } from "openclaw/plugin-sdk/gateway-runtime";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import { sameOwner } from "./owner.ts";

const PER_MINUTE = 20;
const MAX_BODY = 1024;

async function readJson(req: IncomingMessage): Promise<{ readonly code?: unknown }> {
  let text = "";
  for await (const part of req.setEncoding("utf8")) {
    text += part;
    if (text.length > MAX_BODY) return {};
  }
  const body: unknown = JSON.parse(text || "{}");
  return typeof body === "object" && body !== null ? body : {};
}

/** Aprova o código que a página acabou de pedir, como faz o `sudo astro aprovar`. */
async function approve(code: string, address: string): Promise<boolean> {
  const decide = (params: object) =>
    callGatewayFromCli("device.pair.code", { timeout: "10000" }, { code, ...params }, { scopes: ["operator.admin"], sharedStateMode: "read-only", progress: false });
  const { requestId, remoteIp } = await decide({});
  // O código tem de ser do próprio aparelho que pede: assim não serve para aprovar o de outra pessoa.
  if (typeof requestId !== "string" || remoteIp !== address) return false;
  return (await decide({ requestId, decision: "approve" }))["status"] === "approved";
}

/**
 * Deixa entrar sem código os aparelhos da conta Tailscale do dono. A página pergunta primeiro se
 * pode (corpo vazio) e traz depois o código que o OpenClaw lhe deu, para ser aprovado aqui.
 */
export function registerEntry(api: OpenClawPluginApi, path: string, socket: string): void {
  let window = 0;
  let count = 0;
  api.registerHttpRoute({
    path, match: "exact", auth: "plugin",
    handler: async (req: IncomingMessage, res: ServerResponse) => {
      const end = (status: number) => {
        res.writeHead(status, { "cache-control": "no-store", ...(status === 405 && { allow: "POST" }) }).end();
        return true;
      };
      if (req.method !== "POST") return end(405);
      const minute = Math.floor(Date.now() / 60_000);
      if (minute !== window) [window, count] = [minute, 0];
      if (++count > PER_MINUTE) return end(429);
      try {
        if (!await sameOwner(req, socket)) return end(403);
        const { code } = await readJson(req);
        if (code === undefined) return end(200);
        if (typeof code !== "string" || !await approve(code, String(req.headers["x-forwarded-for"]).trim())) return end(403);
        api.logger.info("astro-web: registado um aparelho da conta Tailscale do dono");
        return end(200);
      } catch (error) {
        api.logger.warn(`astro-web: entrada sem código indisponível (${error instanceof Error ? error.message : String(error)})`);
        return end(503);
      }
    },
  });
}
