import { existsSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";

export type MadeFormat = "word" | "excel" | "pdf";
export interface MakeTask {
  readonly format: MadeFormat;
  readonly title: string;
  /** Markdown, com contas nas tabelas. */
  readonly source: string;
}
export type MakeAnswer =
  | { readonly ok: true; readonly bytes: Uint8Array; readonly shown: string; readonly totals: Readonly<Record<string, string>> }
  /** O que o modelo tem de corrigir. */
  | { readonly ok: false; readonly reason: string };

const TIMEOUT_MS = 45_000;
const BUILT = join(import.meta.dirname, "make.worker.js");
const PROGRAM = existsSync(BUILT) ? BUILT : join(import.meta.dirname, "make.worker.ts");

export function makeFile(task: MakeTask, signal?: AbortSignal): Promise<MakeAnswer> {
  return new Promise((ok, fail) => {
    signal?.throwIfAborted();
    const worker = new Worker(PROGRAM, { workerData: task, env: {}, resourceLimits: { maxOldGenerationSizeMb: 512 } });
    const end = (settle: () => void) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      void worker.terminate();
      settle();
    };
    const stop = () => end(() => fail(new Error("documento interrompido")));
    const timer = setTimeout(() => end(() => ok({ ok: false, reason: "O documento demorou demais a fazer. Divida-o em partes." })), TIMEOUT_MS);
    signal?.addEventListener("abort", stop, { once: true });
    worker.once("message", (answer: MakeAnswer) => end(() => ok(answer)));
    worker.once("error", (error) => end(() => fail(error)));
  });
}
