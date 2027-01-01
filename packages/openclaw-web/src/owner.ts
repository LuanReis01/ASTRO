import { request, type IncomingMessage } from "node:http";

/** O que o Tailscale diz de um endereço da rede privada. */
interface WhoIs {
  readonly Node?: { readonly Tags?: readonly string[] };
  readonly UserProfile?: { readonly LoginName?: string };
}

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

/** O pedido veio pelo Tailscale Serve, que corre nesta máquina? O Funnel, que é público, assinala-se. */
export const isBeside = (req: IncomingMessage): boolean =>
  ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "") && !req.headers["tailscale-funnel-request"];

/** O pedido vem de um aparelho da mesma conta Tailscale que é dona desta VM? Não olha para a página que o fez. */
export async function sameTailnetOwner(req: IncomingMessage, socket: string): Promise<boolean> {
  // O Serve escreve sempre estes cabeçalhos por cima dos que vierem.
  if (!isBeside(req)) return false;
  const address = single(req.headers["x-forwarded-for"]);
  const login = single(req.headers["tailscale-user-login"]);
  if (!address || !login) return false;
  const mine = (await tailscale<{ Self?: { TailscaleIPs?: string[] } }>(socket, "status?peers=false")).Self?.TailscaleIPs?.[0];
  if (!mine) return false;
  const [device, server] = await Promise.all([owner(socket, address), owner(socket, mine)]);
  return device !== undefined && device === server && device === login;
}

/** O mesmo, e só a partir da própria página: outro sítio aberto no mesmo navegador traz outra origem. */
export async function sameOwner(req: IncomingMessage, socket: string): Promise<boolean> {
  const host = single(req.headers["x-forwarded-host"]);
  return host !== undefined && host !== "" && req.headers.origin === `https://${host}` && sameTailnetOwner(req, socket);
}
