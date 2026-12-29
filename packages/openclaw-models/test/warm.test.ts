import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { IDLE_MS, Warm } from "../src/warm.ts";

describe("aquecer o primeiro pedido", () => {
  function setup(fails?: string) {
    const clock = { time: 0 };
    const state = { fails };
    const ran: { key: string; blocked: boolean }[] = [];
    const deleted: string[] = [];
    const warm: Warm = new Warm({
      run: async ({ sessionKey }) => {
        ran.push({ key: sessionKey, blocked: warm.has(sessionKey) });
        if (state.fails !== undefined) throw new Error(state.fails);
        return { runId: "1" };
      },
      waitForRun: async () => ({ status: "error" }),
      deleteSession: async ({ sessionKey }) => {
        // Com a base de dados a abrir, apagar também falha.
        if (state.fails?.includes("startup inspection")) throw new Error(state.fails);
        deleted.push(sessionKey);
      },
    }, () => clock.time);
    return { warm, clock, ran, deleted, state };
  }

  test("ao arrancar prepara um pedido que não chega ao modelo, e apaga a conversa", async () => {
    const { warm, ran, deleted } = setup();
    await warm.run();
    assert.equal(ran.length, 1);
    assert.equal(ran[0]!.blocked, true);
    assert.deepEqual(deleted, [ran[0]!.key]);
  });

  test("só repete depois de muito tempo parado, contado do último pedido", async () => {
    const { warm, clock, ran } = setup();
    await warm.run();
    clock.time = IDLE_MS - 1;
    warm.used();
    clock.time = IDLE_MS;
    await warm.run();
    assert.equal(ran.length, 1);
    clock.time = 2 * IDLE_MS;
    await warm.run();
    assert.equal(ran.length, 2);
  });

  test("uma falha não deixa conversas por apagar nem bloqueia as da pessoa", async () => {
    const { warm, ran, deleted } = setup("ocupado");
    await assert.rejects(warm.run(), /ocupado/);
    assert.deepEqual(deleted, [ran[0]!.key]);
    assert.equal(warm.has("agent:main:main"), false);
    assert.equal(warm.has(undefined), false);
  });

  for (const error of ["agent unavailable during gateway startup", "Agent main has not completed startup inspection and preparation."]) test(`com o Gateway ainda a abrir não é avaria, e tenta outra vez logo a seguir: ${error}`, async () => {
    const { warm, clock, ran, state } = setup(error);
    assert.equal(await warm.run(), undefined);
    clock.time = 15_000;
    state.fails = undefined;
    assert.equal(await warm.run(), 0);
    assert.equal(ran.length, 2);
    clock.time = 30_000;
    assert.equal(await warm.run(), undefined);
    assert.equal(ran.length, 2);
  });
});
