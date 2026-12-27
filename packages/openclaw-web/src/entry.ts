import type { IncomingMessage, ServerResponse } from "node:http";
import { request } from "node:http";
import { callGatewayFromCli } from "openclaw/plugin-sdk/gateway-runtime";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";

/** O que o Tailscale diz de um endereço da rede privada. */
interface WhoIs {
  readonly Node?: { readonly Tags?: readonly string[] };
  readonly UserProfile?: { readonly LoginName?: string };
}

const PER_MINUTE = 20;
const MAX_BODY = 1024;

/** Pergunta ao Tailscale desta máquina, pelo socket local. */
function tailscale<T>(socketPath: string, path: string): Promise<T> {
  return new Promise((ok, fail) => {
    const req = request({ socketPath, path: `/localapi/v0/${path}`, headers: { host: "local-tailscaled.sock" }, timeout: 3000 }, (res) => {
      let text = "";
      res.setEncoding("utf8").on("data", (part: string) => { text += part; }).on("error", fail).on("end", () => {
        if (res.statusCode !== 200) return fail(new Error(`o Tailscale respondeu ${res.statusCode}`));
        try { ok(JSON.parse(text) as T); } catch (error) { fail(error as Error); }
      });
    });
    req.on("timeout", () => req.destroy(new Error("o Tailscale não respondeu"))).on("error", fail).end();
  });
}

/** A conta dona de um aparelho. Os que têm etiqueta não são de ninguém. */
async function owner(socket: string, address: string): Promise<string | undefined> {
  const { Node, UserProfile } = await tailscale<WhoIs>(socket, `whois?addr=${encodeURIComponent(address)}`);
  return !Node || Node.Tags?.length ? undefined : UserProfile?.LoginName;
}

const single = (value: string | string[] | undefined): string | undefined => typeof value === "string" && !value.includes(",") ? value.trim() : undefined;

/** O pedido vem de um aparelho da mesma conta Tailscale que é dona desta VM? */
export async function sameOwner(req: IncomingMessage, socket: string): Promise<boolean> {
  // O Serve corre nesta máquina e escreve sempre estes cabeçalhos por cima dos que vierem. O Funnel, que é público, assinala-se.
  if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "") || req.headers["tailscale-funnel-request"]) return false;
  const address = single(req.headers["x-forwarded-for"]);
  const login = single(req.headers["tailscale-user-login"]);
  const host = single(req.headers["x-forwarded-host"]);
  // Só a própria página pode pedir: outro sítio aberto no mesmo navegador traz outra origem.
  if (!address || !login || !host || req.headers.origin !== `https://${host}`) return false;
  const mine = (await tailscale<{ Self?: { TailscaleIPs?: string[] } }>(socket, "status?peers=false")).Self?.TailscaleIPs?.[0];
  if (!mine) return false;
  const [device, server] = await Promise.all([owner(socket, address), owner(socket, mine)]);
  return device !== undefined && device === server && device === login;
}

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
