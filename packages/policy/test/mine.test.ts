import assert from "node:assert/strict";
import { test } from "node:test";
import { answered, isMine, lastAnswered, markMine, takeAnswered } from "../src/mine.ts";

test("só vale o pedido que a página do dono marcou, e por pouco tempo", () => {
  markMine("a", 1_000);
  markMine({ runId: "b" }, 1_000);
  assert.ok(isMine("a", 2_000));
  assert.ok(!isMine("b", 2_000) && !isMine(undefined, 2_000));
  assert.ok(!isMine("a", 70_000));
});

test("o modelo fica a saber uma vez do que se respondeu sem ele", () => {
  answered("s", "agenda", "à pergunta sobre amanhã", 1_000);
  assert.equal(lastAnswered("s", 2_000), "agenda");
  assert.equal(lastAnswered("s", 400_000), undefined);
  assert.equal(lastAnswered("outra", 2_000), undefined);
  assert.equal(takeAnswered("s"), "Você já respondeu, antes desta mensagem: à pergunta sobre amanhã. Não repita.");
  assert.equal(takeAnswered("s"), undefined);
  assert.equal(lastAnswered("s", 2_000), undefined, "o modelo já falou: “e amanhã?” é com ele");
});
