import type { Alert } from "@astro/openclaw-agenda/bridge";
import type { Improvement, News } from "./store.ts";

const one = (p: Improvement) => [
  `**${p.number}. ${p.title}**`,
  `**O que há de novo:** ${p.news}`,
  `**O que muda para você:** ${p.benefit}`,
  `**O que eu mudaria:** ${p.change}`,
  `**Riscos:** ${p.risk}`,
  `**Fontes:** ${p.sources.join(" , ")}`,
].join("\n\n");

/** O que a pessoa lê. */
export function bodyOf({ note, proposals }: News): string {
  if (proposals.length === 0) return `🛠️ **Novidades para o ASTRO**\n\n${note}`;
  const n = proposals[0]!.number;
  return [
    "🛠️ **Novidades para o ASTRO**",
    proposals.length === 1 ? "Encontrei uma melhoria que pode valer a pena:" : `Encontrei ${proposals.length} melhorias que podem valer a pena:`,
    ...proposals.map(one),
    `Você decide. Diga, por exemplo, “aprova a ${n}”, “aprova a ${n}, mas só no PC” ou “recusa a ${n}”. Nada muda no ASTRO sem o seu sim.`,
  ].join("\n\n");
}

export function alertOf({ proposals }: News, sessionKey: string): Alert | undefined {
  if (proposals.length === 0) return undefined;
  const titles = proposals.map((p) => p.title).join("; ");
  const found = proposals.length === 1 ? "uma melhoria" : `${proposals.length} melhorias`;
  return { title: "Novidades para o ASTRO", text: titles, spoken: `Encontrei ${found} para o ASTRO: ${titles}. A explicação está na conversa.`, sessionKey };
}
