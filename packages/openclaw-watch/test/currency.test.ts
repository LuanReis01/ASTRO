import assert from "node:assert/strict";
import { test } from "node:test";
import { asksRate, createRates, currencyAsk, currencyReply, rateUrl, readRate } from "../src/currency.ts";

const NOW = Date.parse("2026-12-31T10:00:00Z");
const body = (extra: object = {}) => JSON.stringify({ date: "2026-12-30", base: "USD", quote: "EUR", rate: 0.8712, ...extra });

test("percebe as perguntas simples, e deixa o resto para o modelo", () => {
  const cases: Array<[string, ReturnType<typeof currencyAsk>]> = [
    ["Quanto está o dólar hoje?", { from: "USD", to: ["EUR"] }],
    ["Quanto que tá o dólar", { from: "USD", to: ["EUR"] }],
    ["Qual é a cotação do dólar?", { from: "USD", to: ["EUR"] }],
    ["ASTRO, quanto vale a libra em reais?", { from: "GBP", to: ["BRL"] }],
    ["Quanto está o euro?", { from: "EUR", to: ["USD", "BRL"] }],
    ["Quanto é 50 dólares em euros?", { from: "USD", to: ["EUR"], amount: 50 }],
    ["Converte 1.500,50 reais para euros", { from: "BRL", to: ["EUR"], amount: 1500.5 }],
    ["Quanto são 2.5 dólares em reais", { from: "USD", to: ["BRL"], amount: 2.5 }],
    ["Quanto está o ouro?", undefined], ["Quanto está o dólar canadense?", undefined], ["Quanto estava o dólar em 2020?", undefined],
    ["Quanto é 50 euros em euros?", undefined], ["Quanto custa um iPhone em dólares?", undefined], ["Compra 50 dólares em euros", undefined],
  ];
  for (const [said, wanted] of cases) assert.deepEqual(currencyAsk(said, "EUR"), wanted, said);
});

test("diz o valor e de quando é", () => {
  const rate = { from: "USD", to: "EUR", rate: 0.8712, date: "2026-12-30" };
  const say = (ask: object, rates = [rate]) => currencyReply({ from: "USD", to: ["EUR"], ...ask }, rates, "Europe/Lisbon", NOW);
  assert.equal(say({}), "O dólar está em 0,87 euros, pelo câmbio de referência de ontem.");
  assert.equal(say({ amount: 50 }), "50 dólares são 43,56 euros, pelo câmbio de referência de ontem.");
  assert.equal(say({ amount: 1 }), "1 dólar é 0,87 euros, pelo câmbio de referência de ontem.");
  const ahead = { ...rate, date: "2027-01-02" };
  assert.equal(currencyReply({ from: "USD", to: ["EUR"] }, [ahead], "Europe/Lisbon", Date.parse("2027-01-01T17:45:00Z")), "O dólar está em 0,87 euros, pelo câmbio de referência mais recente.");
  assert.equal(currencyReply({ from: "USD", to: ["EUR"] }, [ahead], "Europe/Lisbon", Date.parse("2027-01-02T09:00:00Z")), "O dólar está em 0,87 euros, pelo câmbio de referência de hoje.");
  assert.equal(currencyReply({ from: "EUR", to: ["USD", "BRL"] }, [{ from: "EUR", to: "USD", rate: 1.148, date: "2026-12-31" }, { from: "EUR", to: "BRL", rate: 6.2, date: "2026-12-28" }], "Europe/Lisbon", NOW),
    "O euro está em 1,15 dólares e 6,2 reais, pelo câmbio de referência de 28 de dezembro.");
});

test("pelo valor de uma moeda não se pesquisa na internet, mesmo quando fica para o modelo", () => {
  for (const said of ["Quanto está o dólar?", "Quanto está o dólar canadense?", "Qual é a cotação do dólar hoje?", "ASTRO, quanto vale um euro em ienes?", "Cotação da coroa sueca"]) assert.equal(asksRate(said), true, said);
  for (const said of ["Quanto está o ouro?", "Quanto está o Real Madrid?", "Quanto estava o dólar em 2020?", "Qual a cotação do dólar de ontem?", "Quanto custa um iPhone em dólares?", "Pesquise a cotação do dólar", "Quanto está o bitcoin?"]) assert.equal(asksRate(said), false, said);
});

test("recusa um câmbio trocado, velho ou sem valor, e não repete a consulta", async () => {
  for (const bad of [{ rate: 0 }, { rate: "0,87" }, { rate: null }, { quote: "BRL" }, { date: "2026-12-01" }, { date: "ontem" }, { date: "2027-03-01" }]) {
    await assert.rejects(readRate(async () => body(bad), "USD", "EUR", NOW), JSON.stringify(bad));
  }
  const asked: string[] = [];
  const rates = createRates(async (url) => { asked.push(url); return body(); });
  for (const later of [0, 59 * 60_000, 61 * 60_000]) assert.equal((await rates("USD", "EUR", undefined, NOW + later)).rate, 0.8712);
  assert.deepEqual(asked, [rateUrl("USD", "EUR"), rateUrl("USD", "EUR")]);
  await assert.rejects(rates("EUR", "EUR"), /a mesma/);
});
