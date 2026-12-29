import assert from "node:assert/strict";
import { test } from "node:test";
import { earlier } from "../src/history.ts";

const said = (role: string, text: string) => ({ role, content: [{ type: "text", text }] });

test("conta o que se disse, sem ferramentas, avisos nem o pedido atual", () => {
  const text = earlier([
    { role: "user", content: "O gato chama-se Zebra" },
    { role: "assistant", content: [{ type: "toolCall", name: "x" }] },
    { role: "toolResult", content: [{ type: "text", text: "segredo da ferramenta" }] },
    said("assistant", "Que nome bonito"),
    { ...said("assistant", "Model switched from a to b."), openclawDeliveryMirror: { kind: "model-fallback" } },
    said("user", "Cria uma planilha"),
  ], "Cria uma planilha")!;
  assert.match(text, /Usuário: O gato chama-se Zebra\n\nASTRO: Que nome bonito$/);
  assert.doesNotMatch(text, /segredo|switched|planilha/);
});

test("uma conversa nova não acrescenta nada", () => assert.equal(earlier([said("user", "Olá")], "Olá"), undefined));

test("uma conversa longa fica pelas últimas mensagens", () => {
  const text = earlier(Array.from({ length: 100 }, (_, i) => said("user", `mensagem ${i} ${"x".repeat(1000)}`)))!;
  assert.ok(text.length < 18_000);
  assert.match(text, /mensagem 99 /);
  assert.doesNotMatch(text, /mensagem 50 /);
});

test("uma mensagem enorme é cortada, sem levar o resto da conversa com ela", () => {
  const text = earlier([said("user", "O gato chama-se Zebra"), said("assistant", `princípio ${"x".repeat(20_000)} fim`)])!;
  assert.match(text, /Zebra\n\nASTRO: princípio x+\n\[…\]\nx+ fim$/);
  assert.ok(text.length < 18_000);
});

test("instruções que mudaram a meio da conversa não vão como palavras da pessoa", () => {
  const update = "System prompt update. The sections below replace their earlier versions; everything else in the system prompt is unchanged.\n\n## Memória\nNova.";
  const text = earlier([said("user", "O gato chama-se Zebra"), said("assistant", "Anotado"), said("user", "E o cão?"), said("user", update)], "E o cão?")!;
  assert.match(text, /Usuário: O gato chama-se Zebra\n\nASTRO: Anotado$/);
});
