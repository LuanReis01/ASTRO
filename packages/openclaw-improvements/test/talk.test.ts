import assert from "node:assert/strict";
import { test } from "node:test";
import { hintFor, Talk } from "../src/talk.ts";

for (const text of ["Há novidades?", "ha novidades", "Quero acompanhar a melhoria de A.", "Aprova a 2", "Nenhuma das duas. Melhore todas essas opções", "Quero melhorar isso", "Recusa a terceira proposta"]) {
  test(`"${text}" é sobre as melhorias`, () => assert.ok(new Talk().about("a", text)));
}
for (const text of ["Bom dia", "Qual é o melhor restaurante de Lisboa?", "Acende a luz", "Todas"]) {
  test(`"${text}" sozinho não é`, () => assert.ok(!new Talk().about("a", text)));
}

test("logo a seguir, \"todas\" ainda é sobre elas; noutra conversa ou mais tarde, não", () => {
  const talk = new Talk();
  talk.about("a", "Há novidades?", 0);
  assert.ok(talk.about("a", "Isso, as três", 60_000));
  assert.ok(!talk.about("b", "Todas", 60_000));
  assert.ok(!talk.about("a", "Todas", 11 * 60_000));
});

test("só gasta o pedido com instruções quando servem", () => {
  assert.equal(hintFor([], false), undefined);
  assert.match(hintFor([], true)!, /action search/);
  assert.doesNotMatch(hintFor([1, 2], false)!, /astro_improvements/);
  assert.match(hintFor([1, 2], true)!, /1, 2\..*action list.*approve/);
});
