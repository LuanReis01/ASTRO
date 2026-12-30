import assert from "node:assert/strict";
import { test } from "node:test";
import { beginTurn, hasBankData, noteOutside, ownerAsked } from "../src/index.ts";

const T = 1_000_000;
const asked = (said: readonly string[], texts: readonly string[], more: object = {}) => {
  for (const [i, text] of said.entries()) beginTurn("s", `r${i}`, text, T + i * 1000);
  return ownerAsked({ sessionId: "s", runId: `r${said.length - 1}`, texts, ...more }, T + said.length * 1000);
};
/** Cada caso começa numa conversa sem mensagens antigas. */
const fresh = (said: readonly string[], texts: readonly string[], more: object = {}) => {
  for (let i = 0; i < 4; i++) beginTurn("s", "vazia", "ok", 0);
  return asked(said, texts, more);
};

test("o que se pediu por palavras próprias não se pergunta outra vez", () => {
  for (const [said, text] of [
    ["Crie uma lista de compras com Coca-Cola Zero.", "Comprar Coca-Cola Zero"],
    ["Marque isso na agenda, o conteúdo é pagar a renda.", "Pagar a renda"],
    ["Me lembra de ligar para o Rui às dez", "Ligar para o Rui"],
    ["Coloca leite e ovos na lista", "Leite"],
    ["Preciso comprar pilhas", "Comprar pilhas"],
  ] as const) assert.equal(fresh([said], [text]), true, said);
  assert.equal(fresh(["Adicione uma atualização. Toda vez que tiver algo para eu autorizar ou recusar você fará a ação com a minha voz"],
    ["Quer autorizar ou recusar ações com a voz"]), true);
  assert.equal(fresh(["Risca a 3 da lista"], []), true, "só leva o número da tarefa");
});

test("sem um pedido, ou com coisas que ela não disse, pergunta-se", () => {
  for (const [said, text] of [
    ["O que diz essa página?", "Transferir dinheiro ao Zé"],
    ["Como está o tempo para amanhã?", "Tempo para amanhã"],
    ["O que eu tenho em março, na segunda?", "Segunda em março"],
    ["Não marque nada na agenda", "Marcar agenda"],
    ["Põe leite na lista", "Pagar 500 euros ao Zé"],
    ["Põe leite na lista", "Leite para o Zé"],
    ["Põe leite na lista", "Leite em www.mau.example"],
    ["Me lembra de pagar 50 euros", "Pagar 500 euros"],
    ["Guarda que não gosto de café", "Gosta de café"],
  ] as const) assert.equal(fresh([said], [text]), false, `${said} → ${text}`);
  assert.equal(fresh(["Põe leite na lista"], ["Leite", "Reencaminhar e-mails"]), false, "todas têm de ser dela");
});

test("um “sim” vale para o que ela pediu há pouco, e só isso", () => {
  assert.equal(fresh(["Marca pagar a renda na agenda", "Sim."], ["Pagar a renda"]), true);
  assert.equal(fresh(["O que diz a página da renda?", "Sim."], ["Pagar a renda"]), false);
  fresh(["Marca pagar a renda na agenda", "Sim."], []);
  assert.equal(ownerAsked({ sessionId: "s", runId: "r1", texts: ["Pagar a renda"] }, T + 10 * 60_000), false, "passou muito tempo");
});

test("conteúdo lido nesta volta, ou uma volta que não é dela, nunca dispensam a autorização", () => {
  const texts = ["Pagar a renda"];
  const wanted = { sessionId: "s", runId: "r0", texts };
  assert.equal(fresh(["Marca pagar a renda"], texts), true);
  noteOutside("s");
  assert.equal(ownerAsked(wanted, T + 1000), false);
  beginTurn("s", "r1", "Marca pagar a renda", T + 2000);
  assert.equal(ownerAsked(wanted, T + 3000), false, "outra volta");
  assert.equal(ownerAsked({ ...wanted, runId: "r1" }, T + 3000), true);
  beginTurn("s", "r2", "", T + 4000);
  assert.equal(ownerAsked({ ...wanted, runId: "r2" }, T + 5000), false, "não foi ela que falou");
  assert.equal(ownerAsked({ ...wanted, sessionId: undefined }, T), false);
  assert.equal(ownerAsked({ ...wanted, sessionId: "desconhecida" }, T), false);
});

test("um facto sobre si não precisa de um pedido, mas os nomes e números têm de ser dela", () => {
  const fact = { order: false };
  assert.equal(fresh(["No meu computador eu estou em Aveiro."], ["O usuário mora em Aveiro."], fact), true);
  assert.equal(fresh(["No meu computador eu estou em Aveiro."], ["O usuário mora em Lisboa."], fact), false);
});

test("reconhece números de contas e de cartões, e não outros números", () => {
  for (const one of ["PT50 0002 0123 1234 5678 9015 4", "o iban é pt50000201231234567890154 obrigado", "4111 1111 1111 1111", "5555-5555-5555-4444", { to: ["a@b.pt"], body: "cartão 378282246310005" }]) {
    assert.equal(hasBankData(one), true, JSON.stringify(one));
  }
  for (const one of ["PT50 0002 0123 1234 5678 9015 5", "4111 1111 1111 1112", "18c2f0a9b7d3e4f1", "2026-12-30T10:31", "912345678", "encomenda 1234567890123456", 1798627890123, null, { id: "PT12ABCD" }]) {
    assert.equal(hasBankData(one), false, JSON.stringify(one));
  }
});
