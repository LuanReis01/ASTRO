import assert from "node:assert/strict";
import { test } from "node:test";
import { requestKey } from "../src/habits.ts";

test("formas diferentes do mesmo pedido contam como uma", () => {
  const key = requestKey("Apaga a luz");
  assert.ok(key);
  for (const same of ["ASTRO, pode apagar a luz?", "apague as luzes por favor", "Apaga a luz agora!"]) assert.equal(requestKey(same), key, same);
  for (const other of ["Acende a luz", "Apaga a luz da sala", "Desliga a luz"]) assert.notEqual(requestKey(other), key, other);
  assert.notEqual(requestKey("Põe o volume a 30"), requestKey("Põe o volume a 50"));
});

test("conversa, segredos, endereços e textos longos não contam", () => {
  for (const text of ["Bom dia", "obrigado, ASTRO", "Sim", "o meu pin é 1234", "Lê https://exemplo.pt/x agora", "uma linha\noutra linha", "palavra ".repeat(40)]) assert.equal(requestKey(text), undefined, text);
});
