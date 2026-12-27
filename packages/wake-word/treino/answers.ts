/** Junta o detetor (e2e.json) às transcrições (tq_*.json das frases, fq_*.json dos enganos): a quantas o ASTRO respondia? */
import { readdirSync, readFileSync } from "node:fs";
import { afterName } from "../../openclaw-web/app/voice/words.ts";

const { P, F, h } = JSON.parse(readFileSync("e2e.json", "utf8")) as { P: Record<string, number>; F: Record<string, number>; h: number };
const all = (prefix: string) => readdirSync(".").filter((f) => f.startsWith(prefix))
  .flatMap((f) => JSON.parse(readFileSync(f, "utf8")) as { f: string; text: string }[]);
const voices: Record<string, { ativou: number; respondeu: number; frases: number }> = {};
for (const { f, text } of all("tq_")) {
  const voice = (voices[f.split("-")[1]!] ??= { ativou: 0, respondeu: 0, frases: 0 });
  voice.frases += 1;
  if (P[f]! < 0.2) continue;
  voice.ativou += 1;
  if (afterName(text) !== undefined) voice.respondeu += 1;
}
console.table(voices);
console.log(`${h.toFixed(1)} h sem a palavra: ativou ${Object.keys(F).length} vezes e respondia a ${all("fq_").filter(({ text }) => afterName(text) !== undefined).length}`);
