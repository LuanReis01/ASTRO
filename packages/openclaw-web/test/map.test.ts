import assert from "node:assert/strict";
import { test } from "node:test";
import { MOST_ON_MAP, near, placeMemories } from "../app/map.ts";
import type { Fact } from "../app/panel.ts";

const fact = (id: string, kind: Fact["kind"] = "fact"): Fact => ({ id, kind, content: `Memória ${id}`, source: "user", at: 0, validUntil: null, past: false });

test("as memórias com um assunto em comum ficam mais perto do que as outras", () => {
  const facts = Array.from({ length: 20 }, (_, n) => fact(`f${n}`));
  const { dots } = placeMemories(facts, [{ name: "Lyon", ids: ["f3", "f17"] }]);
  const far = (a: string, b: string) => { const [one, two] = [a, b].map((id) => dots.find((dot) => dot.id === id)!); return Math.hypot(one!.x - two!.x, one!.y - two!.y); };
  const others = facts.filter(({ id }) => id !== "f3" && id !== "f17").map(({ id }) => far("f3", id)).sort((a, b) => a - b);
  assert.ok(far("f3", "f17") < others[Math.floor(others.length / 2)]!, `${far("f3", "f17")} ${others}`);
});

test("nenhum ponto fica em cima de outro nem fora do desenho, e o mapa é sempre o mesmo", () => {
  const facts = Array.from({ length: 80 }, (_, n) => fact(`f${n}`, (["fact", "preference", "project"] as const)[n % 3]));
  const subjects = [{ name: "a", ids: ["f1", "f2", "f3"] }, { name: "b", ids: ["f3", "f40"] }];
  const map = placeMemories(facts, subjects);
  assert.deepEqual(placeMemories(facts, subjects), map);
  for (const [i, one] of map.dots.entries()) {
    assert.ok(Number.isFinite(one.x) && Math.abs(one.x) < map.size && Math.abs(one.y) < map.size, one.id);
    for (const two of map.dots.slice(i + 1)) assert.ok(Math.hypot(one.x - two.x, one.y - two.y) > 4, `${one.id} ${two.id}`);
  }
});

test("escolher um ponto acende os que lhe estão ligados", () => {
  const map = placeMemories([fact("a"), fact("b"), fact("c", "preference")], [{ name: "x", ids: ["a", "b"] }]);
  assert.deepEqual([...near(map, "subject:x")].sort(), ["a", "b", "subject:x"]);
  assert.deepEqual([...near(map, "a")].sort(), ["a", "kind:fact", "subject:x"]);
  assert.equal(near(map, "já esquecida").size, 0);
});

test("com muitas memórias mostra as mais recentes, e um assunto só com uma delas não aparece", () => {
  const facts = Array.from({ length: MOST_ON_MAP + 50 }, (_, n) => fact(`f${n}`));
  const start = performance.now();
  const { dots } = placeMemories(facts, [{ name: "x", ids: ["f0", `f${MOST_ON_MAP + 1}`] }]);
  assert.equal(dots.filter(({ what }) => what === "fact").length, MOST_ON_MAP);
  assert.ok(!dots.some(({ what }) => what === "subject"));
  assert.ok(performance.now() - start < 2000);
});
