/** O mapa da memória: onde fica cada ponto. Sem ecrã, para se poder testar. */
import type { Fact, Subject } from "./panel.ts";

/** Mais do que isto não se lê, e demora a arrumar num telemóvel. */
export const MOST_ON_MAP = 200;
export const KIND_NAMES = { preference: "Como você gosta", project: "Projetos", fact: "Sobre você" } as const;

export interface Dot { readonly id: string; readonly what: "me" | "kind" | "subject" | "fact"; readonly name: string; readonly x: number; readonly y: number }
export interface MemoryMap { readonly dots: readonly Dot[]; readonly lines: ReadonlyArray<readonly [number, number]>; readonly size: number }

const TURNS = 220;
/** A distância a que duas pontas de uma ligação ficam bem. */
const LENGTH = 46;
/** O ângulo que reparte pontos num círculo sem os alinhar. */
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** No meio a pessoa, à volta os três géneros, e cada memória perto daquelas com que partilha um assunto. O mesmo conteúdo dá sempre o mesmo mapa. */
export function placeMemories(facts: readonly Fact[], subjects: readonly Subject[]): MemoryMap {
  const shown = facts.slice(0, MOST_ON_MAP);
  const names: Array<Omit<Dot, "x" | "y">> = [{ id: "me", what: "me", name: "Você" }];
  const at = new Map<string, number>();
  const put = (dot: Omit<Dot, "x" | "y">) => { at.set(dot.id, names.length); names.push(dot); return names.length - 1; };
  const lines: Array<readonly [number, number]> = [];
  for (const kind of Object.keys(KIND_NAMES) as Array<Fact["kind"]>) {
    if (shown.some((fact) => fact.kind === kind)) lines.push([0, put({ id: `kind:${kind}`, what: "kind", name: KIND_NAMES[kind] })]);
  }
  for (const { id, kind, content } of shown) lines.push([at.get(`kind:${kind}`)!, put({ id, what: "fact", name: content })]);
  for (const { name, ids } of subjects) {
    const its = ids.filter((id) => at.has(id));
    if (its.length < 2) continue;
    const mine = put({ id: `subject:${name}`, what: "subject", name });
    for (const id of its) lines.push([mine, at.get(id)!]);
  }

  const x = names.map((_, i) => Math.cos(i * GOLDEN) * 18 * Math.sqrt(i)), y = names.map((_, i) => Math.sin(i * GOLDEN) * 18 * Math.sqrt(i));
  for (let turn = 0; turn < TURNS; turn++) {
    const dx = names.map(() => 0), dy = names.map(() => 0);
    const pull = (a: number, b: number, force: number, gapX: number, gapY: number) => {
      dx[a]! += gapX * force; dy[a]! += gapY * force; dx[b]! -= gapX * force; dy[b]! -= gapY * force;
    };
    for (let a = 0; a < names.length; a++) for (let b = a + 1; b < names.length; b++) {
      const gapX = x[a]! - x[b]!, gapY = y[a]! - y[b]!;
      pull(a, b, 900 / (gapX * gapX + gapY * gapY + 1), gapX / 10, gapY / 10);
    }
    for (const [a, b] of lines) {
      const gapX = x[a]! - x[b]!, gapY = y[a]! - y[b]!, far = Math.hypot(gapX, gapY) + 0.01;
      pull(a, b, -0.12 * (far - LENGTH) / far, gapX, gapY);
    }
    // Cada volta mexe menos do que a anterior, até assentar.
    const most = 14 * (1 - turn / TURNS);
    for (let i = 1; i < names.length; i++) {
      dx[i]! -= x[i]! * 0.012; dy[i]! -= y[i]! * 0.012;
      const far = Math.hypot(dx[i]!, dy[i]!) + 1e-9, step = Math.min(far, most) / far;
      x[i]! += dx[i]! * step; y[i]! += dy[i]! * step;
    }
  }
  const round = (value: number) => Math.round(value * 10) / 10;
  return {
    dots: names.map((dot, i) => ({ ...dot, x: round(x[i]!), y: round(y[i]!) })), lines,
    size: Math.ceil(Math.max(60, ...x.map(Math.abs), ...y.map(Math.abs))) + 30,
  };
}

/** Os pontos que acendem com o que se escolheu: ele e aqueles a que está ligado. */
export function near({ dots, lines }: MemoryMap, id: string): ReadonlySet<string> {
  const mine = dots.findIndex((dot) => dot.id === id);
  if (mine < 0) return new Set();
  return new Set([id, ...lines.filter((ends) => ends.includes(mine)).map(([a, b]) => dots[a === mine ? b : a]!.id)]);
}
