import { existsSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";

export interface PdfTask {
  readonly bytes: Uint8Array;
  /** Sem isto, só conta as páginas. */
  readonly read?: {
    readonly from: number;
    readonly to: number;
    readonly asImages: boolean;
    readonly maxLetters: number;
    readonly maxImages: number;
  };
}

export type PdfPart =
  | { readonly type: "text"; readonly page: number; readonly text: string; readonly cut: boolean }
  | { readonly type: "png"; readonly bytes: Uint8Array };

export type PdfAnswer =
  | { readonly ok: true; readonly pages: number; readonly from: number; readonly to: number; readonly parts: readonly PdfPart[] }
  | { readonly ok: false; readonly reason: "password" | "damaged" };

const TIMEOUT_MS = 45_000;
const BUILT = join(import.meta.dirname, "pdf.worker.js");
const PROGRAM = existsSync(BUILT) ? BUILT : join(import.meta.dirname, "pdf.worker.ts");

/** Uma thread por leitura: no fim, a memória toda volta à VM. */
export function openPdf(task: PdfTask, signal?: AbortSignal): Promise<PdfAnswer> {
  return new Promise((ok, fail) => {
    signal?.throwIfAborted();
    const worker = new Worker(PROGRAM, { workerData: task, env: {} });
    const end = (settle: () => void) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      void worker.terminate();
      settle();
    };
    const stop = () => end(() => fail(new Error("leitura interrompida")));
    // Um PDF feito para nunca acabar conta como estragado.
    const timer = setTimeout(() => end(() => ok({ ok: false, reason: "damaged" })), TIMEOUT_MS);
    signal?.addEventListener("abort", stop, { once: true });
    worker.once("message", (answer: PdfAnswer) => end(() => ok(answer)));
    worker.once("error", () => end(() => ok({ ok: false, reason: "damaged" })));
  });
}
