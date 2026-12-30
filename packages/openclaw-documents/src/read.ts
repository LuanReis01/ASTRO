import { resizeToJpeg } from "openclaw/plugin-sdk/media-runtime";
import type { Part, Range, Reading } from "./bridge.ts";
import { openOffice, type OfficePart } from "./office.ts";
import { openPdf } from "./pdf.ts";
import { RefusedFile, type Shelf } from "./shelf.ts";

/** Uns 10 000 tokens: cabe no que o Claude Code aceita de uma ferramenta e poupa os planos. */
const MAX_LETTERS = 30_000;
const MAX_IMAGES = 4;
const SIDE = 1600;
const QUALITY = 80;

/** As partes pedidas de um Word ou de uma planilha, até onde couber. A primeira entra sempre, para a leitura avançar. */
function fit(all: readonly OfficePart[], range: Range): Pick<Reading, "pages" | "from" | "to" | "parts"> {
  const from = Math.min(Math.max(1, range.from ?? 1), all.length);
  const last = Math.min(Math.max(from, range.to ?? all.length), all.length);
  const parts: Part[] = [];
  let letters = 0;
  let to = from - 1;
  for (const { title, text } of all.slice(from - 1, last)) {
    if (to >= from && letters + text.length > MAX_LETTERS) break;
    to += 1;
    letters += text.length;
    const cut = text.length > MAX_LETTERS ? "\n[O resto desta parte não coube]" : "";
    parts.push({ type: "text", text: `[Parte ${to}${title ? `: ${title}` : ""}]\n${text.slice(0, MAX_LETTERS) || "(sem texto)"}${cut}` });
  }
  return { pages: all.length, from, to, parts };
}

/** As páginas pedidas, até onde couber. O texto sai tal como está no documento: quem o mostra ao modelo marca-o como externo. */
export async function readPages(shelf: Shelf, sessionKey: string, id: string, range: Range, signal?: AbortSignal): Promise<Reading | undefined> {
  const own = shelf.get(id);
  const doc = own?.sessionKey === sessionKey ? own : shelf.findMade(id);
  if (!doc) return undefined;
  if (doc.made) return { name: doc.name, unit: "página", pages: 1, from: 1, to: 1, parts: [{ type: "text", text: await shelf.source(doc.id) }] };
  const bytes = await shelf.bytes(id);
  if (doc.kind === "photo") {
    return { name: doc.name, unit: "página", pages: 1, from: 1, to: 1, parts: [{ type: "image", data: bytes.toString("base64"), mimeType: doc.mimeType }] };
  }
  if (doc.kind !== "pdf") {
    const opened = await openOffice(bytes, signal);
    if (!opened.ok) throw new RefusedFile(opened.reason);
    return { name: doc.name, unit: "parte", ...fit(opened.parts, range) };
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
  return { name: doc.name, unit: "página", pages: answer.pages, from: answer.from, to: answer.to, parts };
}
