import assert from "node:assert/strict";
import { test } from "node:test";
import type { Coming } from "../app/panel.ts";
import { left, soon } from "../app/timers.ts";

const one = (id: string, minutes: number, more: Partial<Coming> = {}): Coming => ({ id, kind: "reminder", content: id, at: minutes * 60_000, repeat: null, ...more });

test("só contam os lembretes únicos da próxima hora, os três primeiros", () => {
  const all = [one("longe", 61), one("massa", 10), one("diário", 5, { repeat: "todos os dias" }), one("tarefa", 5, { kind: "task" }), one("chá", 3), one("forno", 40), one("roupa", 60), one("passou", -2)];
  assert.deepEqual(soon(all, 0).map(({ id }) => id), ["chá", "massa", "forno"]);
});
test("diz quanto falta", () => {
  for (const [ms, wanted] of [[600_000, "10:00"], [599_100, "10:00"], [65_000, "1:05"], [900, "0:01"], [0, "agora"], [-5000, "agora"], [3_600_000, "60:00"]] as const) assert.equal(left(ms, 0), wanted);
});
