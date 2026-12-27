import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

/** Tudo o que se publica. O que não está aqui não existe. */
const FILES: Readonly<Record<string, readonly [file: string, type: string]>> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/app.css": ["app.css", "text/css; charset=utf-8"],
  "/icon.svg": ["icon.svg", "image/svg+xml"],
  "/icon-180.png": ["icon-180.png", "image/png"],
};

/**
 * A página tem acesso total ao ASTRO, por isso não carrega nada de fora: nem código, nem
 * imagens. Uma imagem escolhida pelo modelo podia levar dados da conversa no endereço.
 */
const HEADERS: Readonly<Record<string, string>> = {
  "content-security-policy": [
    "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self'", "connect-src 'self'",
    "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
  ].join("; "),
  "cross-origin-opener-policy": "same-origin",
  "permissions-policy": "camera=(), geolocation=(), microphone=()",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "cache-control": "no-cache",
  vary: "accept-encoding",
};

export function createPages(base: string, dir: string) {
  const pages = new Map(Object.entries(FILES).map(([path, [file, type]]) => {
    const body = readFileSync(join(dir, file));
    const etag = `"${createHash("sha256").update(body).digest("base64url").slice(0, 22)}"`;
    return [path, { type, body, etag, gzip: type === "image/png" ? undefined : gzipSync(body, { level: 9 }) }];
  }));

  return (req: IncomingMessage, res: ServerResponse): boolean => {
    const path = new URL(req.url ?? "/", "http://astro.invalid").pathname;
    const end = (status: number, headers: Record<string, string | number> = {}, body?: Buffer | string) => {
      res.writeHead(status, { ...HEADERS, ...headers });
      res.end(req.method === "HEAD" ? undefined : body);
      return true;
    };
    if (req.method !== "GET" && req.method !== "HEAD") return end(405, { allow: "GET, HEAD" });
    // Sem a barra, os endereços relativos da página apontavam para fora dela.
    if (path === base) return end(308, { location: `${base}/` });

    const page = pages.get(path.slice(base.length));
    if (!page) return end(404, { "content-type": "text/plain; charset=utf-8" }, "Não encontrado.");
    if (req.headers["if-none-match"] === page.etag) return end(304, { etag: page.etag });
    const zipped = page.gzip && /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? "")) ? page.gzip : undefined;
    const body = zipped ?? page.body;
    return end(200, {
      "content-type": page.type,
      "content-length": body.length,
      etag: page.etag,
      ...(zipped && { "content-encoding": "gzip" }),
    }, body);
  };
}
