import assert from "node:assert/strict";
import { test } from "node:test";
import { asksProgress, asksToDrop } from "../src/asks.ts";

test("perguntar como vai um trabalho não se confunde com outra conversa", () => {
  for (const one of ["Como vai isso?", "ASTRO, como é que vai isso?", "E a pesquisa, como está?", "Como está a pesquisa?", "Já acabou?", "Já terminou o trabalho?", "Falta muito?", "Quanto tempo falta?", "O que você está fazendo?", "Ainda está nisso?", "A pesquisa já acabou?", "Em que ponto está o trabalho?"]) assert.ok(asksProgress(one), one);
  for (const one of ["Como vai?", "Como vai você?", "Como está o tempo?", "Já acabou o leite?", "Quanto falta para o Natal?", "Falta muito para as férias?", "O que você está fazendo amanhã?", "Em que ponto está o projeto da cozinha?", ""]) assert.ok(!asksProgress(one), one);
});

test("parar um trabalho não é a paragem de emergência nem outro pedido", () => {
  for (const one of ["Para com isso.", "Cancela isso.", "Cancela a pesquisa!", "ASTRO, pode parar o trabalho", "Para essa pesquisa agora."]) assert.ok(asksToDrop(one), one);
  for (const one of ["Para.", "Para tudo!", "Cancela a reunião de amanhã", "Para isso eu preciso de quê?", "Cancela a pesquisa e apaga a luz", "Desliga isso"]) assert.ok(!asksToDrop(one), one);
});
