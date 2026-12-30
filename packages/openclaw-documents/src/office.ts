import { existsSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";

/** Uma parte de um Word ou de uma planilha: estes ficheiros não têm páginas. */
export interface OfficePart { readonly title?: string; readonly text: string }

export type OfficeAnswer =
  | { readonly ok: true; readonly kind: "word" | "excel"; readonly parts: readonly OfficePart[] }
  | { readonly ok: false; readonly reason: "type" | "size" | "damaged" };

const TIMEOUT_MS = 45_000;
const BUILT = join(import.meta.dirname, "office.worker.js");
const PROGRAM = existsSync(BUILT) ? BUILT : join(import.meta.dirname, "office.worker.ts");

/** Numa thread à parte e com memória contada: um ficheiro feito para a encher não para o ASTRO. */
export function openOffice(bytes: Uint8Array, signal?: AbortSignal): Promise<OfficeAnswer> {
  return new Promise((ok, fail) => {
    signal?.throwIfAborted();
    const worker = new Worker(PROGRAM, { workerData: bytes, env: {}, resourceLimits: { maxOldGenerationSizeMb: 768 } });
    const end = (settle: () => void) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      void worker.terminate();
      settle();
    };
    const stop = () => end(() => fail(new Error("leitura interrompida")));
    const timer = setTimeout(() => end(() => ok({ ok: false, reason: "damaged" })), TIMEOUT_MS);
    signal?.addEventListener("abort", stop, { once: true });
    worker.once("message", (answer: OfficeAnswer) => end(() => ok(answer)));
    worker.once("error", () => end(() => ok({ ok: false, reason: "damaged" })));
  });
}
