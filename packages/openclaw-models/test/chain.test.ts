import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createChain } from "../src/chain.ts";

const MIN = 60_000;
const QWEN = "workers-ai/@cf/qwen/qwen3.8-27b";
const HAIKU = "anthropic/claude-haiku-5-5";

describe("um modelo que recusou", () => {
  let time = 0;
  const chain = (...models: string[]) => { time = 0; return createChain(models, () => time); };

  test("sem recusas segue a configuração", () => assert.equal(chain(QWEN, HAIKU).route(), undefined));
  test("fica de fora 10 minutos, e depois o dobro, até 2 horas", () => {
    const models = chain(QWEN, HAIKU);
    for (const minutes of [10, 20, 40, 80, 120, 120]) {
      models.refused(QWEN);
      time += minutes * MIN - 1;
      assert.deepEqual(models.route(), { providerOverride: "anthropic", modelOverride: "claude-haiku-5-5", fallbacksOverride: [] });
      time += 1;
      assert.equal(models.route(), undefined);
    }
  });
  test("quando volta a responder, a conta recomeça", () => {
    const models = chain(QWEN, HAIKU);
    models.refused(QWEN);
    assert.deepEqual(models.resting(), [QWEN]);
    time += 10 * MIN;
    models.answered(QWEN);
    assert.deepEqual(models.resting(), []);
    models.refused(QWEN);
    time += 10 * MIN;
    assert.equal(models.route(), undefined);
  });
  test("os seguintes continuam de reserva, e se todos recusarem tenta-se na mesma", () => {
    const models = chain("openai/gpt", QWEN, HAIKU);
    models.refused("openai/gpt");
    assert.deepEqual(models.route(), { providerOverride: "workers-ai", modelOverride: "@cf/qwen/qwen3.8-27b", fallbacksOverride: [HAIKU] });
    models.refused(QWEN);
    models.refused(HAIKU);
    assert.equal(models.route(), undefined);
  });
  test("o modelo complexo não entra na conta", () => {
    const models = chain(QWEN, HAIKU);
    models.refused("anthropic/claude-sonnet-5-6");
    assert.equal(models.route(), undefined);
  });
});
