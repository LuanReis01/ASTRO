import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createChain } from "../src/chain.ts";

const MIN = 60_000;
const GEMMA = "workers-ai/@cf/google/gemma-4-26b-a4b-it";
const HAIKU = "anthropic/claude-haiku-5-5";

describe("um modelo que recusou", () => {
  let time = 0;
  const chain = (...models: string[]) => { time = 0; return createChain(models, () => time); };

  test("sem recusas segue a configuração", () => assert.equal(chain(GEMMA, HAIKU).route(), undefined));
  test("fica de fora 10 minutos, e depois o dobro, até 2 horas", () => {
    const models = chain(GEMMA, HAIKU);
    for (const minutes of [10, 20, 40, 80, 120, 120]) {
      models.refused(GEMMA);
      time += minutes * MIN - 1;
      assert.deepEqual(models.route(), { providerOverride: "anthropic", modelOverride: "claude-haiku-5-5", fallbacksOverride: [] });
      time += 1;
      assert.equal(models.route(), undefined);
    }
  });
  test("quando volta a responder, a conta recomeça", () => {
    const models = chain(GEMMA, HAIKU);
    models.refused(GEMMA);
    assert.deepEqual(models.resting(), [GEMMA]);
    time += 10 * MIN;
    models.answered(GEMMA);
    assert.deepEqual(models.resting(), []);
    models.refused(GEMMA);
    time += 10 * MIN;
    assert.equal(models.route(), undefined);
  });
  test("os seguintes continuam de reserva, e se todos recusarem tenta-se na mesma", () => {
    const models = chain("openai/gpt", GEMMA, HAIKU);
    models.refused("openai/gpt");
    assert.deepEqual(models.route(), { providerOverride: "workers-ai", modelOverride: "@cf/google/gemma-4-26b-a4b-it", fallbacksOverride: [HAIKU] });
    models.refused(GEMMA);
    models.refused(HAIKU);
    assert.equal(models.route(), undefined);
  });
  test("o modelo complexo não entra na conta", () => {
    const models = chain(GEMMA, HAIKU);
    models.refused("anthropic/claude-sonnet-5-6");
    assert.equal(models.route(), undefined);
  });
});
