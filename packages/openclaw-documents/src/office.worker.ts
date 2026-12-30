/** Corre numa thread à parte: abre um Word ou uma planilha que a pessoa enviou. */
import { parentPort, workerData } from "node:worker_threads";
import type { OfficeAnswer } from "./office.ts";
import { openPackage, TooBig } from "./office/package.ts";
import { readSheets } from "./office/sheets.ts";
import { readWord } from "./office/words.ts";

async function run(bytes: Uint8Array): Promise<OfficeAnswer> {
  const file = await openPackage(bytes);
  if (file.kind === undefined) return { ok: false, reason: "type" };
  return { ok: true, kind: file.kind, parts: await (file.kind === "word" ? readWord(file) : readSheets(file)) };
}

parentPort!.postMessage(await run(workerData as Uint8Array).catch((error: unknown): OfficeAnswer =>
  ({ ok: false, reason: error instanceof TooBig ? "size" : "damaged" })));
