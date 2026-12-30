import { resizeToJpeg } from "openclaw/plugin-sdk/media-runtime";
import type { DocumentInfo, Fetched } from "./bridge.ts";
import { MAX_PHOTO, type Refusal, RefusedFile, type Shelf } from "./shelf.ts";

const WHY: Readonly<Record<Refusal, string>> = {
  type: "Só abro PDF, Word (.docx), Excel (.xlsx), JPEG e PNG.",
  old: "É um Word ou Excel antigo (.doc ou .xls), que não abro. Teria de vir em .docx, .xlsx ou PDF.",
  size: "É grande demais: abro até 20 MB.",
  password: "Está protegido com senha.",
  damaged: "O arquivo está estragado e não abre.",
};
const isPhoto = (bytes: Buffer) => (bytes[0] === 0xff && bytes[1] === 0xd8) || (bytes[0] === 0x89 && bytes[1] === 0x50);

/** Guarda na conversa um ficheiro que o ASTRO foi buscar. O mesmo ficheiro não se guarda duas vezes. */
export async function fetchInto(shelf: Shelf, sessionKey: string, { name, bytes, from }: Fetched): Promise<DocumentInfo | { refused: string }> {
  const info = ({ id, name: known, kind, pages }: DocumentInfo): DocumentInfo => ({ id, name: known, kind, pages });
  const before = shelf.of(sessionKey).find((doc) => doc.from === from);
  if (before) return info(before);
  try {
    // A página encolhe as fotos antes de as enviar. Estas chegam como saíram do telemóvel.
    const ready = isPhoto(bytes) && bytes.length > MAX_PHOTO
      ? await resizeToJpeg({ buffer: bytes, maxSide: 2400, quality: 85, withoutEnlargement: true }).catch(() => { throw new RefusedFile("damaged"); })
      : bytes;
    return info(await shelf.add(name, ready, { sessionKey, from }));
  } catch (error) {
    if (error instanceof RefusedFile) return { refused: WHY[error.reason] };
    throw error;
  }
}
