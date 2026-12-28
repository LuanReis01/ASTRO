/** Corre numa thread à parte: um PDF pesado ou estragado não para o ASTRO. */
import { parentPort, workerData } from "node:worker_threads";
import { createEngine, encodePng, PdfError, type PdfPage } from "clawpdf";
import type { PdfAnswer, PdfPart, PdfTask } from "./pdf.ts";

/** Uma página com menos letras do que isto é quase de certeza uma digitalização. */
const SCANNED = 40;
/** O lado maior de uma página em imagem. Chega para ler letra pequena. */
const SIDE = 1600;

async function picture(page: PdfPage): Promise<PdfPart> {
  const size = page.width >= page.height ? { width: SIDE } : { height: SIDE };
  const { rgba, width, height } = page.render({ ...size, forms: true });
  return { type: "png", bytes: await encodePng(rgba, { width, height }) };
}

async function run({ bytes, read }: PdfTask): Promise<PdfAnswer> {
  const engine = await createEngine();
  const pdf = await engine.open(bytes);
  const pages = pdf.pageCount;
  if (!read) return { ok: true, pages, from: 1, to: 0, parts: [] };
  const from = Math.min(Math.max(1, read.from), pages);
  const last = Math.min(Math.max(from, read.to), pages);
  const parts: PdfPart[] = [];
  let letters = 0;
  let images = 0;
  let to = from - 1;
  for (let number = from; number <= last; number++) {
    const page = pdf.page(number);
    const full = page.text().trim();
    const drawn = read.asImages || full.length < SCANNED;
    // A primeira página entra sempre, para que a leitura avance.
    if (number > from && (letters + full.length > read.maxLetters || (drawn && images >= read.maxImages))) break;
    const text = full.slice(0, read.maxLetters);
    parts.push({ type: "text", page: number, text, cut: text.length < full.length });
    if (drawn) {
      parts.push(await picture(page));
      images += 1;
    }
    letters += text.length;
    to = number;
  }
  return { ok: true, pages, from, to, parts };
}

const answer = await run(workerData as PdfTask).catch((error: unknown): PdfAnswer =>
  ({ ok: false, reason: error instanceof PdfError && error.code === "password" ? "password" : "damaged" }));
parentPort!.postMessage(answer);
