import { resizeToJpeg } from "openclaw/plugin-sdk/media-runtime";
import type { Part, Range, Reading } from "./bridge.ts";
import { openPdf } from "./pdf.ts";
import { RefusedFile, type Shelf } from "./shelf.ts";

/** Uns 10 000 tokens: cabe no que o Claude Code aceita de uma ferramenta e poupa os planos. */
const MAX_LETTERS = 30_000;
const MAX_IMAGES = 4;
const SIDE = 1600;
const QUALITY = 80;

/** As páginas pedidas, até onde couber. O texto sai tal como está no documento: quem o mostra ao modelo marca-o como externo. */
export async function readPages(shelf: Shelf, sessionKey: string, id: string, range: Range, signal?: AbortSignal): Promise<Reading | undefined> {
  const own = shelf.get(id);
  const doc = own?.sessionKey === sessionKey ? own : shelf.findMade(id);
  if (!doc) return undefined;
  if (doc.made) return { name: doc.name, pages: 1, from: 1, to: 1, parts: [{ type: "text", text: await shelf.source(doc.id) }] };
  const bytes = await shelf.bytes(id);
  if (doc.kind === "photo") {
    return { name: doc.name, pages: 1, from: 1, to: 1, parts: [{ type: "image", data: bytes.toString("base64"), mimeType: doc.mimeType }] };
  }
  const answer = await openPdf({
    bytes, read: { from: range.from ?? 1, to: range.to ?? doc.pages, asImages: range.asImages === true, maxLetters: MAX_LETTERS, maxImages: MAX_IMAGES },
  }, signal);
  if (!answer.ok) throw new RefusedFile(answer.reason);
  const parts: Part[] = [];
  for (const part of answer.parts) {
    signal?.throwIfAborted();
    if (part.type === "png") {
      // Uma página digitalizada em PNG passa dos 5 MB que os modelos aceitam.
      const jpeg = await resizeToJpeg({ buffer: Buffer.from(part.bytes), maxSide: SIDE, quality: QUALITY, withoutEnlargement: true });
      parts.push({ type: "image", data: jpeg.toString("base64"), mimeType: "image/jpeg" });
    } else {
      parts.push({ type: "text", text: `[Página ${part.page}]\n${part.text || "(sem texto: ver a imagem)"}${part.cut ? "\n[O resto desta página não coube]" : ""}` });
    }
  }
  return { name: doc.name, pages: answer.pages, from: answer.from, to: answer.to, parts };
}
