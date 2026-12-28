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
