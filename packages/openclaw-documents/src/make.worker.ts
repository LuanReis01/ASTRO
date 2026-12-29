/** Corre numa thread à parte, como a leitura: um documento enorme não para o ASTRO. */
import { parentPort, workerData } from "node:worker_threads";
import { BadContent, readContent, totals } from "./make/blocks.ts";
import type { MakeAnswer, MakeTask } from "./make.ts";

async function run({ format, title, source }: MakeTask): Promise<MakeAnswer> {
  const content = readContent(source);
  const about = { title };
  const bytes = format === "word" ? await (await import("./make/word.ts")).makeWord(content, about)
    : format === "excel" ? await (await import("./make/sheet.ts")).makeSheet(content, about)
    : await (await import("./make/paper.ts")).makePaper(content, about);
  return { ok: true, bytes, shown: content.shown, totals: totals(content.tables) };
}

const answer = await run(workerData as MakeTask).catch((error: unknown): MakeAnswer => {
  if (error instanceof BadContent) return { ok: false, reason: error.message };
  throw error;
});
parentPort!.postMessage(answer);
