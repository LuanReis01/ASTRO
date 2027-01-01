import type { IncomingMessage, ServerResponse } from "node:http";
import { isBeside, sameTailnetOwner } from "@astro/openclaw-web/owner";
import type { Keys } from "./keys.ts";
import { Refused, safePath } from "./names.ts";
import { MAX_FILE, TooBig, type Entry, type Vault } from "./vault.ts";

/** A pasta que o Obsidian vê. Tem de haver uma: o plugin dele recusa-se a usar a raiz. */
export const FOLDER = "ASTRO";
const METHODS = "OPTIONS, PROPFIND, MKCOL, GET, HEAD, PUT, DELETE";
/** Uma primeira sincronização faz centenas de pedidos seguidos. Uma senha errada não precisa de tantos. */
const MOST_WRONG = 20;
const OWNER_MS = 60_000;
const MOST_UPLOADS = 8;

const xml = (text: string) => text.replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`);
const hrefOf = (base: string, path: string, folder: boolean) => `${base}/${[FOLDER, ...path.split("/")].filter(Boolean).map((part) => encodeURIComponent(part).replaceAll("'", "%27")).join("/")}${folder ? "/" : ""}`;
const tagOf = ({ at, size }: Entry) => `"${Math.floor(at).toString(36)}-${size.toString(36)}"`;

const answer = (base: string, entry: Entry) => `<d:response><d:href>${xml(hrefOf(base, entry.path, entry.folder))}</d:href><d:propstat><d:prop>`
  + `<d:resourcetype>${entry.folder ? "<d:collection/>" : ""}</d:resourcetype><d:getlastmodified>${new Date(entry.at).toUTCString()}</d:getlastmodified>`
  + (entry.folder ? "" : `<d:getcontentlength>${entry.size}</d:getcontentlength><d:getetag>${xml(tagOf(entry))}</d:getetag>`)
  + "</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>";

async function body(req: IncomingMessage): Promise<Buffer> {
  const tooBig = () => new TooBig("O arquivo passa de 25 MB.");
  if (Number(req.headers["content-length"] ?? 0) > MAX_FILE) throw tooBig();
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > MAX_FILE) throw tooBig();
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/**
 * A porta por onde o Obsidian traz e leva as notas (WebDAV). Só existe na rede privada, só para a conta Tailscale do
 * dono e só com a senha de um aparelho ligado na página: uma sem a outra não chega.
 */
export function createDav(vault: Vault, keys: Keys, { path: base, socket, warn }: { readonly path: string; readonly socket: string; readonly warn: (text: string) => void }) {
  const owners = new Map<string, number>();
  let minute = 0;
  const wrong = new Map<string, number>();
  let uploads = 0;

  async function owned(req: IncomingMessage): Promise<boolean> {
    if (!isBeside(req)) return false;
    // A senha só por si não chega a quem está noutra conta. Não se pergunta ao Tailscale em todos os pedidos.
    const who = `${String(req.headers["x-forwarded-for"])}\n${String(req.headers["tailscale-user-login"])}`;
    if ((owners.get(who) ?? 0) > Date.now()) return true;
    if (!await sameTailnetOwner(req, socket)) return false;
    if (owners.size > 50) owners.clear();
    owners.set(who, Date.now() + OWNER_MS);
    return true;
  }

  /** O caminho dentro do cofre: "" é a própria pasta. Nada, se não for de lá. */
  function inside(req: IncomingMessage): string | undefined {
    const raw = (req.url ?? "").split(/[?#]/)[0]!;
    if (raw !== base && !raw.startsWith(`${base}/`)) return undefined;
    let parts: string[];
    try { parts = raw.slice(base.length).split("/").filter(Boolean).map(decodeURIComponent); } catch { return undefined; }
    // Uma barra escrita em código dentro de um nome não separa pastas.
    if (parts.some((part) => part.includes("/"))) return undefined;
    if (parts[0] !== FOLDER) return undefined;
    return parts.length === 1 ? "" : safePath(parts.slice(1).join("/"));
  }

  return async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    const end = (status: number, headers: Record<string, string | number> = {}, text?: string | Buffer) => {
      res.writeHead(status, { "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers }).end(text);
      // O resto de um envio recusado não se lê.
      if (!req.complete && status >= 400) req.destroy();
      return true;
    };
    try {
      // O Obsidian não traz origem. Uma página aberta num navegador da mesma rede traz.
      if (/^(?:https?:|null)/i.test(req.headers.origin ?? "") || !await owned(req)) return end(403);
      const now = Math.floor(Date.now() / 60_000);
      if (now !== minute) { minute = now; wrong.clear(); }
      const from = String(req.headers["x-forwarded-for"]);
      const by = (wrong.get(from) ?? 0) >= MOST_WRONG ? undefined : keys.check(req.headers.authorization);
      if (by === undefined) {
        // Sem senha nenhuma não é uma tentativa: uma página qualquer podia gastá-las.
        if (req.headers.authorization !== undefined) wrong.set(from, (wrong.get(from) ?? 0) + 1);
        return (wrong.get(from) ?? 0) > MOST_WRONG ? end(429, { "retry-after": "60" }) : end(401, { "www-authenticate": 'Basic realm="ASTRO", charset="UTF-8"' });
      }
      if (req.method === "OPTIONS") return end(200, { dav: "1", allow: METHODS });
      const path = inside(req);
      if (path === undefined) return end(req.method === "PROPFIND" || req.method === "GET" || req.method === "HEAD" ? 404 : 403);
      const entry = await vault.stat(path);

      switch (req.method) {
        case "PROPFIND": {
          const depth = req.headers.depth ?? "1";
          if (depth !== "0" && depth !== "1") return end(403);
          if (!entry) return end(404);
          const all = [entry, ...(depth === "1" && entry.folder ? await vault.children(path) : [])];
          return end(207, { "content-type": "application/xml; charset=utf-8" }, `<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:">${all.map((one) => answer(base, one)).join("")}</d:multistatus>`);
        }
        case "GET": case "HEAD": {
          if (!entry) return end(404);
          if (entry.folder) return end(405, { allow: METHODS });
          // O navegador nunca abre uma nota como página.
          const headers = { "content-type": "application/octet-stream", "content-disposition": "attachment", "last-modified": new Date(entry.at).toUTCString(), etag: tagOf(entry) };
          if (req.method === "HEAD") return end(200, { ...headers, "content-length": entry.size });
          const bytes = await vault.bytes(path, by);
          return bytes ? end(200, { ...headers, "content-length": bytes.length }, bytes) : end(404);
        }
        case "PUT": {
          if (path === "" || entry?.folder) return end(405, { allow: METHODS });
          if (uploads >= MOST_UPLOADS) return end(429, { "retry-after": "2" });
          uploads += 1;
          try {
            await vault.receive(path, await body(req), by, () => keys.has(by));
          } finally {
            uploads -= 1;
          }
          return end(entry ? 204 : 201);
        }
        case "MKCOL": return end(path !== "" && await vault.folder(path) ? 201 : 405);
        case "DELETE": {
          if (path === "") return end(403);
          if (!entry) return end(404);
          await vault.remove(path, by);
          return end(204);
        }
        default: return end(405, { allow: METHODS });
      }
    } catch (error) {
      if (error instanceof TooBig) return end(507);
      if (error instanceof Refused) return end(409);
      warn(`o cofre não respondeu: ${error instanceof Error ? error.message : String(error)}`);
      return res.headersSent ? (res.destroy(), true) : end(503);
    }
  };
}
