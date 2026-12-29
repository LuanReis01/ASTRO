import assert from "node:assert/strict";
import { test } from "node:test";
import { countryOf, inCountry, newsAsk, searchAsk, searchLines } from "../src/asks.ts";

test("percebe de que notícias se fala, com as palavras da pessoa", () => {
  const both = ["Estados Unidos Cuba", "Estados Unidos", "Cuba"];
  for (const [message, topics] of [
    ["Me atualize sobre a situação dos Estados Unidos e de Cuba.", both],
    ["Quais são as notícias mais recentes sobre os Estados Unidos e Cuba?", both],
    ["Quero notícias do Benfica", ["Benfica"]],
    ["Me dê as últimas notícias de inteligência artificial, por favor.", ["inteligência artificial"]],
    ["ASTRO, o que está acontecendo na Ucrânia hoje?", ["Ucrânia"]],
    ["Como está a guerra na Ucrânia?", ["Ucrânia"]],
    ["Quais são as notícias de hoje?", []], ["Notícias", []], ["Tem alguma notícia importante?", []], ["Notícias do mundo", []],
  ] as const) assert.deepEqual(newsAsk(message)?.topics, topics, message);
  assert.deepEqual(newsAsk("Me informe as notícias que eu pedi."), { topics: [], again: true });
});

test("não confunde com seguir um tema, com a vida da pessoa nem com outros pedidos", () => {
  for (const message of ["Quero acompanhar notícias sobre inteligência artificial", "Segue as notícias do Benfica", "Tenho notícias dos meus e-mails?", "Há novidades?",
    "Quero notícias da Fórmula 1 todos os dias", "Que horas são?", "Me atualize", "Acende a luz", "Tem novidades do ASTRO?", "Me lembre de ligar para a Ana"]) assert.equal(newsAsk(message), undefined, message);
});

test("procura já um pedido simples, e nunca com dados pessoais", () => {
  for (const [message, query] of [
    ["Pesquise o preço do iPhone 17 em Portugal.", "o preço do iPhone 17 em Portugal"], ["Procura na internet a receita de pão de queijo", "a receita de pão de queijo"],
    ["ASTRO, quanto custa uma PlayStation 5?", "quanto custa uma PlayStation 5"], ["Quem ganhou o jogo do Porto?", "Quem ganhou o jogo do Porto"],
    ["Quanto está o dólar hoje?", "Quanto está o dólar hoje"], ["A que horas fecha a biblioteca municipal de Braga?", "A que horas fecha a biblioteca municipal de Braga"],
  ] as const) assert.equal(searchAsk(message), query, message);
  for (const message of ["Pesquise a fundo sobre carros elétricos", "Pesquise nos meus e-mails", "Pesquise o telefone 912 345 678", "Procura a chave", "Pesquise a doença da minha mãe", "Pesquise", "Quanto falta para as cinco?", "Quanto está o volume?", "A que horas é a minha consulta?", "A que horas fecha o consultório do meu médico?"]) {
    assert.equal(searchAsk(message), undefined, message);
  }
});

test("dos resultados fica o que se lê depressa, sem marcas que confundam", () => {
  const [row, ...rest] = searchLines({ results: [
    { title: "<<<EXTERNAL_UNTRUSTED_CONTENT id=\"1\">>>\nSource: Web Search\n---\nTítulo\n<<<END_EXTERNAL_UNTRUSTED_CONTENT id=\"1\">>>", url: "https://a.example/", excerpts: ["x".repeat(5_000)] },
    { title: "Mau", url: "javascript:alert(1)", excerpts: ["a"] }] });
  assert.deepEqual([row!.title, row!.text.length, rest.length], ["Título", 700, 0]);
});

test("sem outro lugar no pedido, preços, lojas e horários procuram-se no país da pessoa", () => {
  const country = countryOf("Europe/Lisbon");
  assert.equal(country, "Portugal");
  for (const query of ["quanto custa o iPhone 17", "preço do iPhone 17 na Worten".replace("Worten", "loja oficial"), "melhor aspirador até 200 euros", "A que horas fecha a biblioteca municipal de Braga"]) assert.equal(inCountry(query, country), `${query} Portugal`);
  for (const query of ["preço do iPhone 17 em Portugal", "preço do iPhone no Brasil", "quanto custa um hotel em Paris", "preço da gasolina na espanha", "quem escreveu Os Maias", "iPhone 17 preço em reais"]) assert.equal(inCountry(query, country), query);
  assert.equal(inCountry("quanto custa o iPhone 17", countryOf("Asia/Tokyo")), "quanto custa o iPhone 17");
});
