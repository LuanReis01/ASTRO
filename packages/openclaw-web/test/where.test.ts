import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { needsPlace } from "../app/where.ts";

describe("só se lê a localização quando o pedido precisa", () => {
  for (const said of ["Qual o tempo de viagem daqui para o estádio do Dragão?", "Há alguma farmácia aberta aqui perto?", "Onde eu estou?", "Eu te autorizo a ver a minha localização", "Restaurantes perto de mim", "Qual é a bomba de gasolina mais próxima?"]) {
    test(said, () => assert.equal(needsPlace(said, true), true));
  }
  test("o tempo só depende disso fora de casa, no telemóvel", () => {
    for (const said of ["Vai chover hoje?", "Como está o tempo?", "Quantos graus estão?", "Está frio lá fora?"]) assert.deepEqual([needsPlace(said, true), needsPlace(said, false)], [true, false], said);
  });
  for (const said of ["Me avisa daqui a 20 minutos", "Que horas são?", "Apaga a luz", "Quanto tempo falta para a reunião?", "Manda um e-mail ao Rui", "Quais são as notícias?", "Onde estão as minhas notas?", "Vem aqui"]) {
    test(`não: ${said}`, () => assert.equal(needsPlace(said, true), false));
  }
});
