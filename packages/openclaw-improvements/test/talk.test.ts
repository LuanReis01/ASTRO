import assert from "node:assert/strict";
import { test } from "node:test";
import { aboutIt, alike } from "../src/alike.ts";
import { asksList, hintFor, readyHint, Talk } from "../src/talk.ts";

for (const text of ["Há novidades?", "ha novidades", "Quero acompanhar a melhoria de A.", "Aprova a 2", "Nenhuma das duas. Melhore todas essas opções", "Quero melhorar isso", "Recusa a terceira proposta", "Implemente também a opção reconhecimento por voz.", "Grave isso também para as próximas atualizações."]) {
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

for (const text of ["Quais são as três melhorias que estão à espera?", "Quais são as melhorias que estão à espera?", "Que melhorias tens para mim?", "Mostra as melhorias", "Tem melhorias pendentes?",
  "ASTRO, lista as melhorias por aprovar", "Há melhorias?", "Quero ver as melhorias do ASTRO", "Que melhorias tenho para aprovar?"]) {
  test(`"${text}" pede só a lista`, () => assert.ok(asksList(text)));
}
for (const text of ["Avance com as melhorias.", "Aprova as melhorias", "Quero aprovar as melhorias", "Que melhorias posso fazer na cozinha?", "Há novidades?", "Quais são os riscos da melhoria 2?", "Quais são as três?", "Procura melhorias"]) {
  test(`"${text}" não é só a lista`, () => assert.ok(!asksList(text)));
}

test("só gasta o pedido com instruções quando servem", () => {
  assert.equal(hintFor([], false), undefined);
  assert.match(hintFor([], true)!, /action search/);
  assert.doesNotMatch(hintFor([1, 2], false)!, /astro_improvements/);
  assert.match(hintFor([1, 2], true)!, /1, 2\..*action list.*approve.*suggest/);
});

test("dois nomes do mesmo pedido são parecidos, e pedidos diferentes não", () => {
  assert.ok(alike("Ver imagens das câmeras", "Mostrar a câmera"));
  assert.ok(!alike("Mostrar a câmera", "Tocar música no Spotify"));
  assert.ok(!alike("Nova função", "Outra opção"), "sem palavras que digam do que se trata");
});

test("com o pedido só vão as mensagens que falam dele, e a de agora", () => {
  assert.deepEqual(aboutIt(["A minha renda é 480.", "Consegue ver a câmera?", "Adicione isso."], "Mostrar a câmera"), ["Consegue ver a câmera?", "Adicione isso."]);
});

test("a função que chegou lembra o que ele tinha pedido", () => {
  assert.equal(readyHint([]), undefined);
  assert.match(readyHint([{ title: "Ver câmeras", words: "Mostre-me a câmera." }])!, /Ver câmeras.*Mostre-me a câmera\..*que sim, cumpra já/s);
});
