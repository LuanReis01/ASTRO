import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { FEATURES, match, STEP } from "../app/voice/detector.ts";
import { endings, SIZE, Speech, wakes, WINDOW, type Step } from "../app/voice/personal.ts";
import { afterName, spelling } from "../app/voice/words.ts";

const file = readFileSync(join(import.meta.dirname, "../models/personal.bin"));
const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer;
const [centre, spread] = [new Float32Array(bytes, 0, FEATURES), new Float32Array(bytes, FEATURES * 4, FEATURES)];

/** Os 20 minutos de fala sem a palavra, tal como o detetor os ouvia. */
const frames = new Int8Array(bytes, bytes.byteLength - 15_000 * FEATURES);
const speech = (at: number) =>
  Float32Array.from({ length: SIZE }, (_, i) => centre[i % FEATURES]! + (spread[i % FEATURES]! * frames[at * FEATURES + i]! * 6) / 127);
/** Faz de conta que a palavra é este pedaço de fala. Cada vez que é dita, sai misturada com outro. */
const word = (time: number) => {
  const other = speech(7000 + time * 40);
  return speech(3000).map((value, i) => 0.75 * value + 0.25 * other[i]!);
};

const step = (volume: number, features = new Float32Array(FEATURES), wake = 0): Step =>
  ({ audio: new Float32Array(STEP).fill(volume), heard: { wake, voice: 1, features } });

describe("aprender uma voz", () => {
  const weights = new Speech(bytes).learn(Array.from({ length: 12 }, (_, i) => word(i)));

  test("reconhece o que é parecido com as gravações, e não o resto", () => {
    assert.equal(weights.length, SIZE + 1);
    for (let i = 12; i < 32; i++) {
      assert.ok(match(weights, word(i)) >= 0.6, `parecido ${i}: ${match(weights, word(i))}`);
      assert.ok(match(weights, speech(7000 + i * 40)) < 0.2, `outro ${i}`);
    }
  });
  test("com 20 minutos de fala, engana-se cerca de 10 vezes", () => {
    let count = 0;
    let last = -Infinity;
    for (let at = 0, before = 0; at <= 15_000 - WINDOW; at++) {
      const now = match(weights, speech(at));
      if (Math.min(now, before) >= 0.2 && at - last > 25) { count += 1; last = at; }
      before = now;
    }
    assert.ok(count > 0 && count <= 11, `enganou-se ${count} vezes`);
  });
  test("a palavra acaba no último passo com som, mesmo com ruído de fundo", () => {
    const steps = Array.from({ length: 40 }, (_, i) => step(i >= 20 && i < 26 ? 0.3 : 0.002, new Float32Array(FEATURES).fill(i)));
    const windows = endings(steps);
    assert.deepEqual(windows.map((w) => w.at(-1)), [25, 26, 27, 28]);
    assert.deepEqual(windows.map((w) => w[0]), [25, 26, 27, 28].map((end) => end - WINDOW + 1));
  });
  test("só conta com dois passos seguidos, do modelo geral ou do treino", () => {
    const quiet = Array.from({ length: 20 }, () => step(0));
    assert.equal(wakes([...quiet, step(0, undefined, 0.9), ...quiet], 0.2), false);
    assert.equal(wakes([...quiet, step(0, undefined, 0.9), step(0, undefined, 0.3)], 0.2), true);
  });
});

describe("como a transcrição escreve o nome", () => {
  test("aprende uma forma nova e passa a aceitá-la no princípio do pedido", () => {
    assert.equal(spelling("Austrou."), "austrou");
    assert.equal(spelling("Os três"), "os tres");
    assert.equal(afterName("Austrou, que horas são?"), undefined);
    assert.equal(afterName("Austrou, que horas são?", ["austrou"]), "Que horas são?");
    assert.equal(afterName("Os três. Que horas são?", ["os tres"]), "Que horas são?");
    assert.equal(afterName("Os trens atrasaram", ["os tres"]), undefined);
  });
  test("não aprende o que já conhece, nem formas curtas ou compridas demais", () => {
    for (const heard of ["Astro.", "", "É.", "Eu fui à loja"]) assert.equal(spelling(heard), undefined, heard);
  });
});
