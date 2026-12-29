/** Onde aparece cada documento que o ASTRO fez. Não depende do navegador. */
import type { Doc } from "./files.ts";
import type { Entry } from "./transcript.ts";

/** Os documentos feitos em cada resposta, presos à última mensagem dela. */
export function byTurn(entries: readonly Entry[], documents: readonly Doc[]): Map<string, Doc[]> {
  const made = documents.filter((doc) => doc.made);
  const found = new Map<string, Doc[]>();
  if (!made.length || !entries.length) return found;
  /** A última mensagem de cada resposta. */
  const ends = new Map<string, string>();
  let turn: string | undefined;
  for (const entry of entries) {
    if (entry.role === "user") turn = entry.sendId;
    if (turn !== undefined) ends.set(turn, entry.id);
  }
  for (const doc of made) {
    const end = ends.get(doc.made!.runId ?? "");
    if (end !== undefined) found.set(end, [...found.get(end) ?? [], doc]);
  }
  return found;
}
