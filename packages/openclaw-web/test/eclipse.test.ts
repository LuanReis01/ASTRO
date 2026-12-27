import assert from "node:assert/strict";
import { test } from "node:test";
import { Motion, swell } from "../app/eclipse.ts";

const SILENCE = { person: 0, astro: 0 };
const run = (motion: Motion, seconds: number, ...rest: [Parameters<Motion["step"]>[1], Parameters<Motion["step"]>[2]]) => {
  for (let i = 0; i < seconds * 60; i++) motion.step(1 / 60, ...rest, false);
};

test("cada estado toma o lugar do anterior", () => {
  const motion = new Motion();
  for (const [mode, index] of [["hearing", 1], ["thinking", 2], ["speaking", 3], ["waiting", 0]] as const) {
    run(motion, 2, mode, SILENCE);
    assert.ok(motion.weights[index]! > 0.99, mode);
    assert.ok(Math.abs(motion.weights.reduce((a, b) => a + b) - 1) < 1e-6);
  }
});

test("o ruído de fundo não acende o eclipse, e a voz acende", () => {
  assert.equal(swell(0.15), 0);
  assert.ok(swell(0.9) > 0.7);
});

test("à espera, a voz do ASTRO não conta e a da pessoa quase não se vê", () => {
  const motion = new Motion();
  run(motion, 1, "waiting", { person: 1, astro: 1 });
  assert.equal(motion.astro, 0);
  assert.ok(motion.person < 0.3);
});

test("a voz do ASTRO afasta-se do disco com o tempo", () => {
  const motion = new Motion();
  run(motion, 0.15, "speaking", { person: 0, astro: 1 });
  assert.ok(motion.past[0]! > 0.8);
  assert.equal(motion.past[31], 0);
  run(motion, 1, "speaking", { person: 0, astro: 1 });
  assert.ok(motion.past[31]! > 0.8);
});

test("depois de pensar, o ponto de luz volta ao lugar", () => {
  const motion = new Motion();
  run(motion, 3, "thinking", SILENCE);
  assert.ok(motion.turn > 5);
  run(motion, 5, "waiting", SILENCE);
  const turns = motion.turn / (Math.PI * 2);
  assert.ok(Math.abs(turns - Math.round(turns)) < 0.01);
});

test("com os movimentos reduzidos, muda de estado sem se mexer", () => {
  const motion = new Motion();
  const { time } = motion;
  motion.step(1, "speaking", { person: 1, astro: 1 }, true);
  assert.deepEqual(motion.weights, [0, 0, 0, 1]);
  assert.deepEqual([motion.time, motion.turn, motion.person, motion.astro], [time, 0, 0, 0]);
});
