import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request, type IncomingMessage } from "node:http";
import { createServer } from "node:https";
import type { AddressInfo, Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const NAME = "astro.teste.ts.net";

/** Faz o que o Tailscale Serve faz na VM: recebe HTTPS com o nome da máquina e entrega ao Gateway em 127.0.0.1. */
export async function startServe() {
  const dir = mkdtempSync(join(tmpdir(), "astro-tls-"));
  execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "2",
    "-subj", `/CN=${NAME}`, "-keyout", join(dir, "key"), "-out", join(dir, "cert")], { stdio: "ignore" });
  const server = createServer({ key: readFileSync(join(dir, "key")), cert: readFileSync(join(dir, "cert")) });
  rmSync(dir, { recursive: true });

  let target = 0;
  let mute = false;
  const forward = (req: IncomingMessage) => request({
    host: "127.0.0.1", port: target, method: req.method, path: req.url,
    headers: {
      ...req.headers,
      "x-forwarded-for": "100.101.102.103", "x-forwarded-host": req.headers.host, "x-forwarded-proto": "https",
      "tailscale-user-login": "teste@example.com", "tailscale-user-name": "Teste",
    },
  });
  server.on("request", (req, res) => {
    const out = forward(req).on("error", () => res.destroy()).on("response", (reply) => {
      res.writeHead(reply.statusCode ?? 502, reply.headers);
      reply.pipe(res);
    });
    req.pipe(out);
  });
  server.on("upgrade", (req: IncomingMessage, near: Socket, early: Buffer) => {
    forward(req).on("error", () => near.destroy()).on("upgrade", (reply, far, first: Buffer) => {
      // Os primeiros dados podem chegar colados à resposta HTTP.
      if (first.length) far.unshift(first);
      if (early.length) near.unshift(early);
      const headers = Object.entries(reply.headers).map(([k, v]) => `${k}: ${String(v)}\r\n`).join("");
      near.write(`HTTP/1.1 101 Switching Protocols\r\n${headers}\r\n`);
      for (const [a, b] of [[near, far], [far, near]] as const) a.on("error", () => {}).on("close", () => b.destroy());
      near.pipe(far);
      if (mute) far.resume();
      else far.pipe(near);
    }).end();
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return {
    origin: `https://${NAME}:${(server.address() as AddressInfo).port}`,
    to: (port: number) => { target = port; },
    /** As ligações seguintes abrem, mas o Gateway nunca chega a falar. */
    mute: (on: boolean) => { mute = on; },
    stop: () => new Promise<void>((ok) => { server.closeAllConnections(); server.close(() => ok()); }),
  };
}
