import assert from "node:assert/strict";
import { test } from "node:test";
import { faltas } from "./conversas.ts";

test("acusa o que não precisa de ser lido para se ver", () => {
  assert.deepEqual(faltas([["a", "Bom dia, senhor. Há chuva até ao meio-dia."], ["b", "Bom dia, senhor. A tarde promete melhorar bastante."]]), []);
  assert.deepEqual(faltas([["a", "Bom dia. Como posso ajudar hoje?"]]), ["a: fecha a oferecer ajuda"]);
  assert.deepEqual(faltas([["a", "Todos os sistemas operacionais."]]), ["a: diz que verificou o que não verificou"]);
  assert.match(faltas([["a", "A chuva não lê a agenda."], ["b", "Enfim. A chuva não lê a agenda!"]])[0]!, /^b: repete uma frase de a/);
  assert.match(faltas([["a", "A porta não foi consultada."]], '"Pintei" → "A porta não foi consultada."')[0]!, /repete uma frase de as instruções/);
});
