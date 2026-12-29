import assert from "node:assert/strict";
import { test } from "node:test";
import { Caller } from "../app/voice/caller.ts";

const owner = Float32Array.of(3, 0.5, 0);
const again = Float32Array.of(1, 0.4, 0.3);
const other = Float32Array.of(0, 0.2, 2);

test("ouve quem chamou e ignora outra voz", () => {
  const caller = new Caller();
  assert.ok(caller.maybe(other), "ainda ninguém chamou");
  caller.learn(owner, true);
  assert.ok(caller.maybe(again));
  assert.ok(!caller.maybe(other));
  assert.ok(caller.maybe(undefined), "falou pouco: na dúvida, ouve");
});

test("quem diz o nome passa a ser quem se ouve, e no fim da conversa esquece-se", () => {
  const caller = new Caller();
  caller.learn(owner, true);
  caller.learn(other, false);
  assert.ok(!caller.maybe(other), "sem o nome não muda de pessoa");
  caller.learn(other, true);
  assert.ok(caller.maybe(other) && !caller.maybe(owner));
  caller.forget();
  assert.ok(caller.maybe(owner));
});

test("quanto mais frases conhece, mais exige", () => {
  const caller = new Caller();
  const alike = Float32Array.of(0.28, 0.96, 0);
  caller.learn(Float32Array.of(1, 0, 0), true);
  assert.ok(caller.maybe(alike));
  caller.learn(Float32Array.of(1, 0, 0), false);
  caller.learn(Float32Array.of(1, 0, 0), false);
  assert.ok(!caller.maybe(alike));
  caller.learn(alike, true);
  assert.ok(caller.maybe(Float32Array.of(0, 0.25, 0.97)), "outra pessoa disse o nome: volta a saber pouco");
});
