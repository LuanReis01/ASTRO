import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { homeIn, homeSaid, weatherReply, type WeatherAsk } from "../src/direct.ts";
import { placeUrl, readForecast } from "../src/weather.ts";
import { at, forecastJson, LISBON, PLACES } from "./fake.ts";

const NOW = at("2026-12-28T10:00");
const reply = async (message: string, options: Parameters<typeof forecastJson>[1] = {}, before?: WeatherAsk, now = NOW) =>
  weatherReply(message, await readForecast(async () => forecastJson("2026-12-28", options), LISBON, now), before, now)?.text;

describe("o tempo sem o modelo", () => {
  test("diz se chove, e a que horas", async () => {
    assert.equal(await reply("Vai chover hoje?", { rainFrom: 15, rainTo: 18 }), "Sim, hoje deve chover em Lisboa das 15h às 18h. A chance é de 80%.");
    assert.equal(await reply("Astro, será que vai chover amanhã?"), "Não, amanhã não deve chover em Lisboa.");
    assert.equal(await reply("Preciso de um guarda-chuva hoje?", { rainFrom: 2, rainTo: 5 }), "Não, hoje não deve chover em Lisboa.", "a chuva da madrugada já passou");
  });
  test("diz como está e quantos graus estão", async () => {
    assert.equal(await reply("Como está o tempo?"), "Agora estão 14 graus em Lisboa, com céu nublado. Hoje a máxima é de 16 graus. Não deve chover.");
    assert.equal(await reply("Qual é a previsão do tempo para quarta-feira?"), "Na quarta, em Lisboa, sol com algumas nuvens, entre 9 e 16 graus. Não deve chover.");
    assert.equal(await reply("Quantos graus estão agora?"), "Agora estão 14 graus em Lisboa, com sensação de 12 graus. Hoje fica entre 9 e 16 graus.");
  });
  test("“e amanhã?” continua a pergunta anterior, e só essa", async () => {
    assert.equal(await reply("E amanhã?", {}, "rain"), "Não, amanhã não deve chover em Lisboa.");
    assert.equal(await reply("E no sábado?", {}, "heat"), "No sábado, em Lisboa, fica entre 9 e 16 graus.");
    assert.equal(await reply("E amanhã?"), undefined);
    assert.equal(await reply("Obrigado.", {}, "rain"), undefined);
  });
  for (const message of ["Vai chover no Porto amanhã?", "Vai chover amanhã e o que tenho marcado?", "Devo levar casaco?", "Vai chover na segunda?", "Quanto tempo falta?", "Como está o tempo no fim de semana?"]) {
    test(`fica para o modelo: ${message}`, async () => assert.equal(await reply(message), undefined));
  }
  test("de madrugada só “amanhã” fica para o modelo", async () => {
    assert.equal(await reply("Vai chover amanhã?", {}, undefined, at("2026-12-28T01:30")), undefined);
    assert.equal(await reply("Vai chover hoje?", {}, undefined, at("2026-12-28T01:30")), "Não, hoje não deve chover em Lisboa.");
  });
});

describe("a cidade da pessoa sem o modelo", () => {
  for (const [message, name, moved = false] of [
    ["Eu moro em Braga.", "Braga"], ["Moro em Aveiro.", "Aveiro"], ["A minha casa fica em Setúbal.", "Setúbal"], ["ASTRO, agora vivo no Porto", "Porto"], ["Moro em Vila Nova de Gaia.", "Vila Nova de Gaia"],
    ["moro na Maia agora", "Maia"], ["Mudei para o Porto na semana passada.", "Porto", true], ["Mudei-me para Évora.", "Évora", true], ["Já me mudei para São João da Madeira", "São João da Madeira", true],
  ] as const) test(message, () => assert.deepEqual(homeSaid(message), { name, moved }));
  for (const message of ["Moro com a minha irmã.", "Moro em casa dos meus pais", "Vivo em paz", "Onde eu moro?", "Moro em Braga?", "Moro em Braga com a Ana", "Moro num apartamento", "O Rui mora em Braga", "Não moro em Braga", "Moro perto de Braga", "Moro em Braga e quero saber se chove", "Mudei de ideias", "Mudei para um telemóvel novo", "Morava em Braga"]) {
    test(`fica para o modelo: ${message}`, () => assert.equal(homeSaid(message), undefined));
  }
  test("procura primeiro no país dela e só aceita o mesmo nome", async () => {
    const asked: string[] = [];
    const get = async (url: string) => { asked.push(url); return url === placeUrl("Lisboa") ? PLACES : JSON.stringify({ results: [{ name: "Parisot", latitude: 1, longitude: 1, timezone: "Europe/Paris", country: "França" }] }); };
    const find = (name: string, moved = false, country: string | undefined = "Portugal") => homeIn(get, { name, moved }, country, AbortSignal.timeout(1_000));
    assert.equal((await find("Lisboa"))?.name, LISBON.name);
    assert.match((await find("Lisboa", false, "Moçambique"))?.name ?? "", /Moçambique/);
    assert.equal(await find("Paris"), undefined);
    const before = asked.length;
    assert.equal(await find("Portugal"), undefined);
    assert.equal(asked.length, before);
    assert.equal(await find("Lisboa", true, "Espanha"), undefined, "mudar para um nome de outro país fica para o modelo");
  });
});
