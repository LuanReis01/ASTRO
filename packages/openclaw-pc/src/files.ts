import { createHash, randomBytes } from "node:crypto";
import { byLabel, byWords, documentBytes, labelOf, type Fetched, type Find } from "@astro/openclaw-documents/bridge";
import type { Hub } from "./hub.ts";

/** Cada pedido leva um pedaço, para uma resposta do PC caber no que a porta aceita. */
export const PIECE = 480 * 1024;
const PIECE_MS = 40_000;
const EXTENSIONS: Readonly<Record<string, readonly [string, ...string[]]>> = {
  "application/pdf": ["pdf"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ["docx"],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ["xlsx"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
};
const extensionOf = (path: string) => /\.([^./\\]+)$/.exec(path)?.[1]?.toLowerCase();

/** O que não é texto e se abre como um documento. O PC explica porque não aceita um .doc ou .xls. */
export const isDocument = (path: string) => /\.(?:pdf|docx?|xlsx?|jpe?g|png)$/i.test(path.trim());

/** Acerta o documento e o caminho antes de se pedir autorização: a pessoa vê exatamente o que fica guardado, e onde. */
export function savable(params: Readonly<Record<string, unknown>>, find: Find): { params?: Record<string, unknown>; wrong?: string } | undefined {
  const { action, document, path } = params;
  if (action !== "save" || typeof document !== "string" || typeof path !== "string") return undefined;
  const doc = byWords(document, find);
  if (!doc) return { wrong: `Não encontro o documento "${document.slice(0, 100)}", e nada foi guardado. Só dá para guardar o que está nesta conversa ou um documento que você fez. Use o id ou o nome.` };
  const extensions = EXTENSIONS[doc.mimeType];
  if (!extensions) return { wrong: "Esse tipo de documento não se guarda no PC." };
  const parts = path.replaceAll("\\", "/").split("/").filter(Boolean);
  // Só a pasta: fica com o nome que o documento já tem.
  if (parts.length === 1) parts.push(extensions.includes(extensionOf(doc.name) ?? "") ? doc.name : `${doc.name}.${extensions[0]}`);
  const full = parts.join("/");
  if (!extensions.includes(extensionOf(full) ?? "")) return { wrong: `Escreva o caminho completo, com o nome do arquivo terminado em .${extensions[0]}. Nada foi guardado.` };
  const label = labelOf(doc);
  return label === document && full === path ? undefined : { params: { ...params, document: label, path: full } };
}

interface Piece { readonly path: string; readonly size: number; readonly modified: string; readonly data: string }

/** Traz um documento do PC, aos pedaços. */
export async function fetchDocument(hub: Pick<Hub, "call">, path: string, signal?: AbortSignal): Promise<Fetched> {
  const parts: Buffer[] = [];
  let first: Piece | undefined;
  let offset = 0;
  do {
    const piece = await hub.call("fetch", { path, offset }, PIECE_MS, signal) as Piece;
    first ??= piece;
    const bytes = Buffer.from(piece.data, "base64");
    // A meio de ser guardado por outro programa, sairia uma mistura das duas versões.
    if (piece.size !== first.size || piece.modified !== first.modified || (!bytes.length && offset < first.size)) throw new Error("O arquivo mudou enquanto eu o lia. Tente de novo.");
    parts.push(bytes);
    offset += bytes.length;
  } while (offset < first.size);
  return { name: first.path.split("/").at(-1)!, bytes: Buffer.concat(parts), from: `pc:${first.path}:${first.modified}:${first.size}` };
}

/** Guarda no PC a versão que a pessoa autorizou. O PC só lhe dá o nome certo depois de a ter inteira. */
export async function saveDocument(hub: Pick<Hub, "call">, find: Find, label: string, path: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const doc = byLabel(label, find);
  if (!doc) throw new Error("Esse documento já não existe, e nada foi guardado.");
  const bytes = await documentBytes(doc.id);
  const whole = { id: randomBytes(6).toString("hex"), path, total: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), outside: !doc.made };
  for (let offset = 0; ;) {
    const piece = bytes.subarray(offset, offset + PIECE);
    const result = await hub.call("save", { ...whole, offset, data: piece.toString("base64") }, PIECE_MS, signal);
    offset += piece.length;
    if (offset >= bytes.length) return result as Record<string, unknown>;
  }
}
