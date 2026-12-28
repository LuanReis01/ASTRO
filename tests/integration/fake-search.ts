import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createTlsServer } from "node:https";
import { connect, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HOST = "search.parallel.ai";
export const STUCK = "(nunca responde)";

/**
 * Substitui o serviço de pesquisa. O Gateway sai por um proxy que só deixa passar este endereço
 * e o entrega a um servidor local, por isso o plugin e as proteções de rede são os reais.
 */
export async function startFakeSearch(
  results: Array<{ url: string; title: string; excerpts: string[] }>,
  /** Páginas da Internet falsa, por endereço completo. As que tiverem STUCK nunca respondem. */
  pages: Readonly<Record<string, string>> = {},
) {
  const hosts = [...new Set(Object.keys(pages).map((page) => new URL(page).hostname))];
  const dir = mkdtempSync(join(tmpdir(), "astro-pesquisa-"));
  const [key, cert] = [join(dir, "key.pem"), join(dir, "cert.pem")];
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", `/CN=${HOST}`,
    "-addext", `subjectAltName=${[HOST, ...hosts].map((host) => `DNS:${host}`).join()}`, "-keyout", key, "-out", cert], { stdio: "ignore" });
  const visits: string[] = [];
  const searches: Array<Record<string, unknown>> = [];
  const refused: string[] = [];
  let down = false;
  const service = createTlsServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
    if (req.headers.host !== HOST) {
      const page = `https://${req.headers.host}${req.url}`;
      visits.push(page);
      if (pages[page] === STUCK) return;
      return void res.writeHead(pages[page] ? 200 : 404, { "content-type": "text/html; charset=utf-8" }).end(pages[page] ?? "");
    }
    let body = "";
    req.on("data", (d) => (body += d)).on("end", () => {
      if (down) return void res.writeHead(429).end("rate limited");
      const { id, method, params } = JSON.parse(body);
      if (id === undefined) return void res.writeHead(202).end();
      if (method === "tools/call") searches.push(params.arguments);
      const result = method === "initialize"
        ? { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "falso", version: "1" } }
        : { structuredContent: { search_id: "s", results } };
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, result }));
    });
  });
  const proxy = createServer((_, res) => res.writeHead(403).end());
  proxy.on("connect", (req, socket, head) => {
    if (![HOST, ...hosts].some((host) => req.url === `${host}:443`)) { refused.push(req.url ?? ""); return void socket.end("HTTP/1.1 403 Forbidden\r\n\r\n"); }
    const upstream = connect((service.address() as AddressInfo).port, "127.0.0.1", () => {
      socket.write("HTTP/1.1 200 OK\r\n\r\n");
      upstream.write(head);
      upstream.pipe(socket).pipe(upstream);
    });
    upstream.on("error", () => socket.destroy());
    socket.on("error", () => upstream.destroy());
  });
  await Promise.all([service, proxy].map((s) => new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok))));
  const url = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
  return {
    env: { HTTPS_PROXY: url, NO_PROXY: "127.0.0.1,localhost", NODE_EXTRA_CA_CERTS: cert },
    /** O que saiu para o serviço de pesquisa. */
    searches,
    /** As páginas que se abriram. */
    visits,
    refused,
    fail(value: boolean) { down = value; },
    async stop() {
      service.closeAllConnections();
      proxy.closeAllConnections();
      service.close();
      proxy.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
