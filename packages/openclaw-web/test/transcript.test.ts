import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isNotice, liveText, mergeTail, readText, toEntries, type Entry } from "../app/transcript.ts";
import { details, when } from "../app/words.ts";

const row = (seq: number, over: object = {}) =>
  ({ role: "assistant", content: [{ type: "text", text: `t${seq}` }], __openclaw: { id: `m${seq}`, seq }, ...over });
const entry = (seq: number, over: Partial<Entry> = {}): Entry =>
  ({ id: `m${seq}:${seq}`, seq, role: "assistant", text: `t${seq}`, attachments: 0, ...over });

describe("histórico do Gateway", () => {
  test("mostra o que a pessoa e o ASTRO disseram e esconde os passos internos", () => {
    const entries = toEntries([
      row(1, { role: "user", content: "Olá", idempotencyKey: "k1:user" }),
      row(2, { content: [{ type: "toolCall", name: "x" }], stopReason: "toolUse" }),
      row(3, { role: "toolResult" }),
      row(4, { content: [{ type: "thinking", thinking: "segredo" }, { type: "text", text: "Oi" }] }),
      row(5, { content: "Model switched from a to b.", openclawDeliveryMirror: { kind: "model-fallback" } }),
      "lixo", null,
    ]);
    assert.deepEqual(entries, [
      entry(1, { role: "user", text: "Olá", sendId: "k1" }),
      entry(4, { text: "Oi" }),
    ]);
  });

  test("quando um modelo recusa e outro responde, só se vê a resposta", () => {
    const refusal = (seq: number) => row(seq, { content: [{ type: "text", text: "API Error: Request rejected (429) · You've hit your session limit" }] });
    const fallback = row(2, { content: "Model switched from a to b.", openclawDeliveryMirror: { kind: "model-fallback" } });
    assert.deepEqual(toEntries([refusal(1), fallback, row(3, { content: "Sobram 13" })]), [entry(3, { text: "Sobram 13" })]);
    // Sem ninguém a responder em vez dele, a pessoa tem de saber que o Pro chegou ao limite.
    assert.equal(toEntries([refusal(1)]).length, 1);
  });

  test("não esconde o que não sabe mostrar", () => {
    const [image, stopped, failed, cut, reset] = toEntries([
      row(1, { content: [{ type: "image", url: "/x" }] }),
      row(2, { openclawAbort: { aborted: true } }),
      row(3, { content: [], stopReason: "error" }),
      row(4, { __openclaw: { id: "m4", seq: 4, truncated: true } }),
      { __openclaw: { id: "m5", seq: 5, kind: "reset" } },
    ]);
    assert.equal(image?.attachments, 1);
    assert.equal(stopped?.stopped, true);
    assert.equal(failed?.failed, true);
    assert.equal(cut?.truncated, true);
    assert.equal(reset?.role, "divider");
  });

  test("linhas da mesma mensagem têm identificadores diferentes", () => {
    const ids = toEntries([row(1), row(1), row(1)]).map((e) => e.id);
    assert.equal(new Set(ids).size, 3);
  });
});

describe("juntar leituras", () => {
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => entry(from + i));

  test("mantém o que já se tinha lido para trás", () => {
    assert.deepEqual(mergeTail(range(1, 8), range(5, 10)), range(1, 10));
  });
  test("se a conversa avançou demais ou recomeçou, não deixa um buraco escondido", () => {
    assert.deepEqual(mergeTail(range(1, 8), range(20, 25)), range(20, 25));
    assert.deepEqual(mergeTail(range(1, 8), []), []);
  });
  test("o texto a chegar não anda para trás nem aparece duas vezes", () => {
    assert.equal(liveText("um", "um dois", undefined), "um dois");
    assert.equal(liveText("um dois três", "um dois", undefined), "um dois três");
    assert.equal(liveText("", "t4", entry(4)), "");
  });
});

describe("textos", () => {
  test("o pedido de autorização mostra tudo, mesmo cortado", () => {
    assert.deepEqual(details('{"id":"1","content":"a","n":[2]}'), [["id", "1"], ["conteúdo", "a"], ["n", "[2]"]]);
    assert.deepEqual(details(JSON.stringify({ action: "save", days: ["mon"], steps: [
      { do: "device", device: "Luz", on: true, level: 30 }, { do: "say", text: "Olá" }, { do: "alexa_routine", text: "Café" }, { do: "alexa", text: "toca samba", device: "Luz" },
    ] })), [["ação", "guardar"], ["dias", "segunda"], ["passos",
      '1. ligar Luz, nível (%): 30\n2. dizer na Alexa: “Olá”\n3. correr a rotina da Alexa “Café”\n4. {"do":"alexa","text":"toca samba","device":"Luz"}']]);
    assert.deepEqual(details(JSON.stringify({ steps: [
      { do: "pc", action: "open", target: "Word" }, { do: "pc", action: "window", target: "Word", place: "left" }, { do: "pc", action: "window", target: "Chrome", place: "monitor", monitor: 2 },
      { do: "pc", action: "sound", volume: 20, media: "play_pause" }, { do: "pc", action: "app_volume", target: "Discord", volume: 0 }, { do: "pc", action: "lock" }, { do: "pc", action: "open", target: "Word", volume: 5 },
    ] })), [["passos", `1. no PC: abrir Word\n2. no PC: pôr à esquerda (Word)\n3. no PC: passar para o monitor 2 (Chrome)\n4. no PC: volume a 20% e tocar ou pausar a música
5. no PC: volume de Discord a 0%\n6. no PC: bloquear\n7. {"do":"pc","action":"open","target":"Word","volume":5}`]]);
    assert.deepEqual(details('{"content":"a [CORTADO'), [["", '{"content":"a [CORTADO']]);
  });
  test("datas relativas ao dia", () => {
    const now = new Date(2026, 11, 27, 9, 0).getTime();
    assert.equal(when(new Date(2026, 11, 27, 8, 5).getTime(), now), "08:05");
    assert.equal(when(new Date(2026, 11, 26, 23, 0).getTime(), now), "ontem");
    assert.match(when(new Date(2026, 11, 3).getTime(), now), /^3 de dez/);
  });
});

test("o aviso de que respondeu outro modelo não é a resposta", () => {
  // Como o Gateway o manda quando a quota gratuita acaba, com o mesmo identificador da resposta.
  const notice = { role: "assistant", content: [{ type: "text", text: "↪️ Model Fallback: anthropic/claude-haiku-5-5", openclawStatusNotice: true, openclawFallback: true }] };
  assert.ok(isNotice(notice));
  assert.ok(!isNotice({ role: "assistant", content: [{ type: "text", text: "Acesa." }] }));
  assert.ok(!isNotice(undefined));
});

test("as instruções de entrega do OpenClaw não se mostram nem se dizem", () => {
  assert.equal(readText({ content: [{ type: "text", text: "[[reply_to:027b640d-c283]]" }] }), "");
  assert.equal(readText({ content: "[[reply_to_current]] Olá [1] [[nota]]" }), "Olá [1] [[nota]]");
});
