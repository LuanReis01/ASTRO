/** O último bloco JSON de uma resposta, ou nada. */
export function readJson(report: string): unknown {
  for (const block of [...report.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]!).reverse().concat(report)) {
    const from = block.search(/[[{]/);
    const to = Math.max(block.lastIndexOf("]"), block.lastIndexOf("}"));
    if (from < 0 || to < from) continue;
    try { return JSON.parse(block.slice(from, to + 1)); } catch { /* o bloco anterior pode servir */ }
  }
  return undefined;
}
