import assert from "node:assert/strict";
import { test } from "node:test";
import { shownOf } from "../app/island.ts";
import type { Mode, VoiceState } from "../app/voice/voice.ts";

const state = (mode: Mode, more: Partial<VoiceState> = {}): VoiceState => ({ mode, problem: undefined, asks: false, line: "", ...more });

test("a ilha mostra a conversa, e só com a página tapada", () => {
  const cases: Array<[VoiceState, string, string]> = [
    [state("hearing"), "hearing", "Ouvindo…"], [state("thinking"), "thinking", "Pensando…"], [state("thinking", { line: "Vai chover?" }), "thinking", "“Vai chover?”"],
    [state("speaking", { line: "Não chove." }), "speaking", "Não chove."], [state("open", { asks: true }), "asks", "Diga “eu autorizo” ou “eu recuso”"],
    [state("hearing", { asks: true }), "hearing", "Ouvindo…"],
    ...(["off", "starting", "waiting", "open", "blocked", "elsewhere"] as const).map((mode): [VoiceState, string, string] => [state(mode), "", ""]),
  ];
  for (const [voice, mode, text] of cases) {
    assert.deepEqual(shownOf(voice, false), { mode, text }, voice.mode);
    assert.deepEqual(shownOf(voice, true), { mode: "", text: "" }, voice.mode);
  }
});
