import { createECDH, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(createRequire(new URL("../../packages/openclaw-agenda/package.json", import.meta.url)).resolve("web-push"));
const ece = require("http_ece") as { decrypt(body: Buffer, options: object): Buffer };

/** O nome é o da Apple, mas `env` faz o Gateway entregar aqui o que lhe enviar. */
const HOST = "astro-teste.push.apple.com";

/** O serviço de avisos de um navegador, com as chaves que o navegador guardaria para decifrar o que chega. */
export async function startPushService() {
  const dir = mkdtempSync(join(tmpdir(), "astro-avisos-"));
  const browser = createECDH("prime256v1");
  browser.generateKeys();
  const auth = randomBytes(16);
  const received: Array<{ readonly headers: IncomingHttpHeaders; readonly payload: string }> = [];
  let status = 201;
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (d: Buffer) => chunks.push(d)).on("end", () => {
      const payload = ece.decrypt(Buffer.concat(chunks), { version: "aes128gcm", privateKey: browser, authSecret: auth.toString("base64url") });
      received.push({ headers: req.headers, payload: payload.toString("utf8") });
      res.writeHead(status).end();
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const { port } = server.address() as AddressInfo;
  const detour = join(dir, "desvio.mjs");
  writeFileSync(detour, `
    import http from "node:http";
    import https from "node:https";
    const real = https.request;
    https.request = (options, ...rest) => options?.hostname === ${JSON.stringify(HOST)}
      ? http.request({ ...options, protocol: "http:", host: "127.0.0.1", hostname: "127.0.0.1", port: ${port}, agent: undefined }, ...rest)
      : real(options, ...rest);
  `);
  return {
    env: { NODE_OPTIONS: `--import=${pathToFileURL(detour).href}` },
    subscription: { endpoint: `https://${HOST}/dispositivo`, keys: { p256dh: browser.getPublicKey("base64url"), auth: auth.toString("base64url") } },
    received,
    answer: (value: number) => { status = value; },
    stop: () => new Promise<void>((ok) => { server.closeAllConnections(); server.close(() => { rmSync(dir, { recursive: true, force: true }); ok(); }); }),
  };
}
