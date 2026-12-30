import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createPlan, readingOf, weigh, type Day, type Reading } from "../src/usage.ts";

const HOUR = 3_600_000;
const START = Date.parse("2026-12-30T10:00:00Z");
const line = (info: object) => JSON.stringify({ type: "rate_limit_event", rate_limit_info: info });
const windows = (hours: number, week: number) => ({ five_hour: { utilization: hours, resetsAt: START / 1000 + 3600 }, seven_day: { utilization: week, resetsAt: START / 1000 + 86_400 } });

describe("o que o Claude Code diz do plano", () => {
  test("lê as duas janelas da última linha que as traga", () => {
    const output = [line({ unifiedWindows: windows(0.1, 0.2) }), '{"type":"assistant"}', line({ status: "allowed", isUsingOverage: false, unifiedWindows: windows(0.48, 0.525) }), "{estragado"].join("\n");
    assert.deepEqual(readingOf(output, START), { at: START, hours: { used: 48, resetsAt: START + HOUR }, week: { used: 53, resetsAt: START + 24 * HOUR }, paying: false });
  });
  test("percebe a linha de uma conta Pro verdadeira", () => {
    const real = '{"type":"rate_limit_event","rate_limit_info":{"status":"allowed","resetsAt":1798671600,"rateLimitType":"five_hour","overageStatus":"rejected","overageDisabledReason":"out_of_credits","isUsingOverage":false,"unifiedWindows":{"five_hour":{"utilization":0.02,"resetsAt":1798671600,"status":"allowed"},"seven_day":{"utilization":0.54,"resetsAt":1799168400,"status":"allowed"}},"usageScopes":{"others":{}},"fastWeeklyPace":{"utilization":0.54,"resetsAt":1799168400}}}';
    assert.deepEqual(readingOf(real, START), { at: START, hours: { used: 2, resetsAt: 1798671600_000 }, week: { used: 54, resetsAt: 1799168400_000 }, paying: false });
  });
  test("sem percentagens, não inventa", () => {
    for (const output of ["", "erro", '{"type":"rate_limit_event"', line({ status: "allowed" }), line({ unifiedWindows: { five_hour: { utilization: "0.4" } } })]) assert.equal(readingOf(output, START), undefined);
  });
  test("vê quando já se gastam créditos pagos", () => assert.equal(readingOf(line({ isUsingOverage: true, unifiedWindows: windows(1, 0.5) }), START)?.paying, true));
});

test("pesa cada tipo de token pelo que custa", () => assert.equal(weigh({ input: 100, output: 10, cacheRead: 1000, cacheWrite: 50 }), 350));

describe("a pausa do trabalho em segundo plano", () => {
  const make = (first?: Partial<Reading>) => {
    const saved = new Map<string, Day>();
    const state = { now: START, reads: 0, next: first && { at: START, paying: false, ...first } as Reading | undefined };
    const start = () => createPlan({
      limits: { hours: 75, week: 90, day: 1000 }, dayOf: (now) => new Date(now).toISOString().slice(0, 10), now: () => state.now,
      shelf: { lookup: async (day) => saved.get(day), register: async (day, spent) => { saved.set(day, spent); } },
      read: async () => { state.reads++; return state.next; },
    });
    return { state, saved, start, plan: start() };
  };
  const window = (used: number, hours: number) => ({ used, resetsAt: START + hours * HOUR });

  test("com folga, avança, e não lê outra vez dentro de dez minutos", async () => {
    const { plan, state } = make({ hours: window(74, 1), week: window(89, 50) });
    assert.equal(await plan.pause(), undefined);
    assert.equal(await plan.pause(), undefined);
    assert.equal(state.reads, 1);
    state.now += 11 * 60_000;
    await plan.pause();
    assert.equal(state.reads, 2);
  });
  test("perto do limite, para até a janela recomeçar, sem gastar leituras", async () => {
    const { plan, state } = make({ hours: window(75, 2), week: window(50, 50) });
    assert.deepEqual(await plan.pause(), { reason: "hours", until: START + 2 * HOUR });
    state.now += HOUR;
    assert.equal((await plan.pause())?.reason, "hours");
    assert.equal(state.reads, 1);
    state.next = { at: START, paying: false, hours: window(3, 7) };
    state.now += HOUR;
    assert.equal(await plan.pause(), undefined);
    assert.equal(state.reads, 2);
  });
  test("a semana manda mais do que as 5 horas", async () => assert.equal((await make({ hours: window(80, 1), week: window(90, 50) }).plan.pause())?.reason, "week"));
  test("com créditos pagos em uso, para, e volta a ver mais tarde", async () => {
    const { plan, state } = make({ hours: window(10, 1), paying: true });
    assert.deepEqual(await plan.pause(), { reason: "paying" });
    state.next = { at: START, paying: false, hours: window(10, 1) };
    state.now += 11 * 60_000;
    assert.equal(await plan.pause(), undefined);
  });
  test("sem conseguir ler, vale o máximo por dia, que um reinício não apaga e só conta o segundo plano", async () => {
    const { plan, state, start } = make();
    await plan.used("conversa", { input: 5000 }, false);
    assert.equal(await plan.pause(), undefined);
    await plan.used("fundo", { input: 500 }, true);
    await plan.used("fundo", { output: 100 }, true);
    assert.deepEqual(await plan.pause(), { reason: "day" });
    const again = start();
    assert.deepEqual(await again.pause(), { reason: "day" });
    assert.deepEqual(again.status().today, { runs: 3, all: 6000, background: 1000 });
    state.now += 24 * HOUR;
    assert.equal(await again.pause(), undefined);
    assert.deepEqual([plan.spent("fundo"), plan.spent("fundo")], [1000, 0]);
  });
  test("duas respostas ao mesmo tempo contam as duas", async () => {
    const { plan, saved } = make();
    await Promise.all([plan.used("a", { input: 1 }, true), plan.used("b", { input: 2 }, true)]);
    assert.deepEqual([...saved.values()], [{ runs: 2, all: 3, background: 3 }]);
  });
  test("uma janela que já recomeçou aparece vazia", async () => {
    const { plan, state } = make({ hours: window(70, 1) });
    await plan.pause();
    state.now += 2 * HOUR;
    assert.equal(plan.status().hours?.used, 0);
  });
});
