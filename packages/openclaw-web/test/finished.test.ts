import assert from "node:assert/strict";
import { test } from "node:test";
import { ENDED, HANGING, isFinished, joinParts, patience, PAUSED } from "../app/voice/finished.ts";

test("um pedido inteiro acabou", () => {
  for (const heard of ["Astro, que horas são?", "Apaga a luz da sala.", "Me lembra amanhã de ligar para o Rui às 10.", "E amanhã?", "E você?", "Sim, pode enviar.", "Não.", "Quero.",
    "Manda um e-mail para a Ana dizendo que eu vou jantar.", "Qual é o melhor aspirador?", "Hum.", ""]) assert.ok(isFinished(heard), heard);
});

test("uma frase que ficou no ar ainda não acabou", () => {
  for (const heard of ["Me lembra amanhã", "Me lembra amanhã.", "Manda um e-mail para a Ana.", "Quanto custa o...", "Quero saber o preço do.", "Cria um lembrete para amanhã às dez.",
    "Vai chover amanhã, hein?", "Me fala qual é o melhor.", "Pesquisa.", "Eu queria ir ao cinema com."]) assert.ok(!isFinished(heard), heard);
});

test("espera-se mais quando falta alguma coisa ou se conta uma história comprida", () => {
  assert.equal(patience("Que horas são?"), ENDED);
  assert.equal(patience("Me lembra amanhã."), HANGING);
  assert.equal(patience("Ontem fui ao mercado com a minha mãe e estava tudo muito caro e cheio de gente."), PAUSED);
  assert.equal(patience("Ontem fui ao mercado com a minha mãe e estava tudo muito caro, você sabe porquê?"), ENDED);
});

test("as partes juntam-se sem os pontos que a pausa lhes pôs, nem os sons de quem pensa", () => {
  assert.equal(joinParts(["Astro, me lembra amanhã de ligar.", "Hum.", "Para o Rui às dez."]), "Astro, me lembra amanhã de ligar para o Rui às dez.");
  assert.equal(joinParts(["Vai chover?", "E amanhã?"]), "Vai chover? E amanhã?");
  assert.equal(joinParts(["", "Hum."]), "");
});
