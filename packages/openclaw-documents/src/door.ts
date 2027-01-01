import type { IncomingMessage, ServerResponse } from "node:http";
import { askOwn } from "@astro/memory/bridge";
import { askVault } from "@astro/openclaw-notes/bridge";
import { dispatchGatewayMethod } from "openclaw/plugin-sdk/gateway-method-runtime";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import { type Everything, pack, readTalks } from "./export.ts";
import { MAX_FILE, RefusedFile, type Shelf, type Stored } from "./shelf.ts";
import { Tickets } from "./tickets.ts";

const ID = /^[0-9a-f]{12}$/;
export const MAX_PER_MESSAGE = 5;
/** Abrir documentos enche a memória. */
const MAX_AT_ONCE = 3;

const known = (doc: Stored) => ({ id: doc.id, name: doc.name, kind: doc.kind, pages: doc.pages, ...(doc.sendId && { sendId: doc.sendId }), ...(doc.made && { made: { runId: doc.made.runId, version: doc.made.version, at: doc.at, mimeType: doc.mimeType } }) });

async function body(req: IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > MAX_FILE) throw new RefusedFile("size");
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/**
 * Por onde a página envia e vê documentos. Os ficheiros vão por HTTP, para não prender a conversa
 * enquanto sobem; cada endereço pede-se antes pela ligação autenticada e só serve uma vez.
 */
export function registerDoor(api: OpenClawPluginApi, shelf: Shelf, path: string, zone: string): void {
  const uploads = new Tickets<{ readonly name: string }>();
  const views = new Tickets<{ readonly id: string }>();
  const exports = new Tickets<Everything>();
  let packing = false;
  let busy = 0;
  // Só o dono: a página dele tem este acesso, um dispositivo limitado não.
  const scope = { scope: "operator.admin" as const };
  const invalid = { code: "INVALID_REQUEST", message: "Pedido inválido." };

  api.registerGatewayMethod("astro.documents.upload", ({ params: { name }, respond }) =>
    typeof name === "string" && name.length <= 1000 ? respond(true, { ticket: uploads.give({ name }) }) : respond(false, undefined, invalid), scope);

  api.registerGatewayMethod("astro.documents.view", ({ params: { id }, respond }) =>
    typeof id === "string" && (shelf.get(id)?.kind === "photo" || shelf.get(id)?.made) ? respond(true, { ticket: views.give({ id }) }) : respond(false, undefined, invalid), scope);

  api.registerGatewayMethod("astro.documents.attach", ({ params: { ids, sessionKey, sendId }, respond }) => {
    const usable = Array.isArray(ids) && ids.length <= MAX_PER_MESSAGE && ids.every((id) => typeof id === "string" && ID.test(id))
      && typeof sessionKey === "string" && typeof sendId === "string" && sendId.length <= 100;
    if (!usable || !shelf.attach(ids as string[], sessionKey as string, sendId as string)) return respond(false, undefined, invalid);
    respond(true, {});
  }, scope);

  api.registerGatewayMethod("astro.documents.list", ({ params: { sessionKey }, respond }) =>
    typeof sessionKey === "string" ? respond(true, { documents: shelf.of(sessionKey).map(known) }) : respond(false, undefined, invalid), scope);

  /** O que diz um documento feito pelo ASTRO, com as contas feitas. */
  api.registerGatewayMethod("astro.documents.show", async ({ params: { id }, respond }) => {
    const text = typeof id === "string" && shelf.get(id)?.made ? await shelf.shown(id).catch(() => undefined) : undefined;
    if (text === undefined) return respond(false, undefined, invalid);
    respond(true, { text });
  }, scope);

  api.registerGatewayMethod("astro.documents.discard", ({ params: { id }, respond }) => {
    if (typeof id !== "string") return respond(false, undefined, invalid);
    shelf.discard(id);
    respond(true, {});
  }, scope);

  /** Lê já tudo o que precisa do acesso da página. O ficheiro faz-se quando ela o vier buscar. */
  api.registerGatewayMethod("astro.data.export", async ({ respond }) => {
    try {
      const dispatch = async <T>(method: string, params: object) => {
        const { ok, payload, error } = await dispatchGatewayMethod(method, params);
        if (!ok) throw new Error(error?.message ?? `${method} falhou`);
        return payload as T;
      };
      const own = askOwn();
      respond(true, { ticket: exports.give({ files: await own.files(), data: await own.data(), talks: await readTalks(dispatch, zone), notes: await askVault() }) });
    } catch (error) {
      api.logger.warn(`astro-documents: a exportação falhou: ${error instanceof Error ? error.message : String(error)}`);
      respond(false, undefined, { code: "UNAVAILABLE", message: "Não foi possível juntar os seus dados." });
    }
  }, scope);

  api.registerHttpRoute({
    path, match: "prefix", auth: "plugin",
    handler: async (req: IncomingMessage, res: ServerResponse) => {
      const ticket = new URL(req.url ?? "/", "http://astro.invalid").pathname.slice(path.length + 1);
      const end = (status: number, answer?: object) => {
        // Sem ler o resto do que vinha a caminho, a ligação não se pode voltar a usar.
        if (!req.complete) res.setHeader("connection", "close");
        res.writeHead(status, { "cache-control": "no-store", "x-content-type-options": "nosniff", "content-type": "application/json" });
        res.end(JSON.stringify(answer ?? {}));
        return true;
      };
      if (req.method === "GET") {
        const everything = exports.take(ticket);
        if (everything) {
          if (packing) return end(503, { reason: "busy" });
          packing = true;
          try {
            const bytes = await pack(everything, shelf);
            res.writeHead(200, { "content-type": "application/zip", "content-length": bytes.length, "cache-control": "no-store", "x-content-type-options": "nosniff", "content-disposition": "attachment" }).end(bytes);
          } catch (error) {
            api.logger.warn(`astro-documents: não foi possível juntar os dados: ${error instanceof Error ? error.message : String(error)}`);
            return end(500);
          } finally {
            packing = false;
          }
          return true;
        }
        const id = views.take(ticket)?.id;
        const doc = id === undefined ? undefined : shelf.get(id);
        if (!doc) return end(404);
        const bytes = await shelf.bytes(doc.id).catch(() => undefined);
        if (!bytes) return end(404);
        res.writeHead(200, {
          "content-type": doc.mimeType, "content-length": bytes.length, "cache-control": "no-store", "x-content-type-options": "nosniff",
          ...(doc.made && { "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(doc.name).replace(/['()*]/g, (sign) => `%${sign.charCodeAt(0).toString(16)}`)}` }),
          "content-security-policy": "default-src 'none'; sandbox",
        }).end(bytes);
        return true;
      }
      const wanted = req.method === "POST" ? uploads.take(ticket) : undefined;
      if (!wanted) return end(404);
      if (busy >= MAX_AT_ONCE) return end(503, { reason: "busy" });
      busy += 1;
      try {
        return end(200, known(await shelf.add(wanted.name, await body(req))));
      } catch (error) {
        if (error instanceof RefusedFile) return end(422, { reason: error.reason });
        // O registo não leva o nome do ficheiro.
        api.logger.warn(`astro-documents: não foi possível guardar um ficheiro: ${error instanceof Error ? error.message : String(error)}`);
        return res.destroyed ? true : end(500);
      } finally {
        busy -= 1;
      }
    },
  });
}
