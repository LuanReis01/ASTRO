/** Onde aparece o que o ASTRO fez: documentos e mensagens por enviar. Não depende do navegador. */
import type { Draft } from "./drafts.ts";
import type { Doc } from "./files.ts";
import type { Entry } from "./transcript.ts";

/** O que foi feito em cada resposta, preso à última mensagem dela. */
function atTheEnd<T>(entries: readonly Entry[], made: readonly T[], runOf: (one: T) => string | undefined): Map<string, T[]> {
  const found = new Map<string, T[]>();
  if (!made.length || !entries.length) return found;
  /** A última mensagem de cada resposta. */
  const ends = new Map<string, string>();
  let turn: string | undefined;
  for (const entry of entries) {
    if (entry.role === "user") turn = entry.sendId;
    if (turn !== undefined) ends.set(turn, entry.id);
  }
  for (const one of made) {
    const end = ends.get(runOf(one) ?? "");
    if (end !== undefined) found.set(end, [...found.get(end) ?? [], one]);
  }
  return found;
}

export const byTurn = (entries: readonly Entry[], documents: readonly Doc[]): Map<string, Doc[]> =>
  atTheEnd(entries, documents.filter((doc) => doc.made), (doc) => doc.made!.runId);
export const draftsByTurn = (entries: readonly Entry[], drafts: readonly Draft[]): Map<string, Draft[]> => atTheEnd(entries, drafts, (draft) => draft.runId);
