import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { createTestDatabase, type TestDatabase } from "../../../packages/memory/test/db/database.ts";
import { forecastJson, LISBON, pagesFor, shop } from "../../../packages/openclaw-watch/test/fake.ts";
import { rateUrl } from "../../../packages/openclaw-watch/src/currency.ts";
import { script, startFakeModel } from "../fake-model.ts";
import { startFakeSearch } from "../fake-search.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { pair, type Paired } from "../paired.ts";

const SHOP = "https://loja.example/fone";
const add = (args: object = {}) => ({ tool: "astro_watch", args: { action: "add", label: "Fone Sony", url: SHOP, wanted: "price_below", price: 250, ...args } });

describe("OpenClaw real com o tempo e as vigias", { timeout: 180_000 }, () => {
  let db: TestDatabase;
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let web: Awaited<ReturnType<typeof startFakeSearch>>;
  let gw: Gateway;
  let app: Paired;
  const pages: Record<string, string> = { ...pagesFor(forecastJson(new Date().toISOString().slice(0, 10), { rainFrom: 0, rainTo: 24 })), [SHOP]: shop("279.99", "InStock"),
    ...Object.fromEntries(([["USD", 0.8712], ["CAD", 0.625]] as const).map(([base, rate]) => [rateUrl(base, "EUR"), JSON.stringify({ date: new Date().toISOString().slice(0, 10), base, quote: "EUR", rate })])),
  };

  before(async () => {
    [db, model] = await Promise.all([createTestDatabase(), startFakeModel()]);
    web = await startFakeSearch([], pages);
    gw = await startGateway({ plugin: true, fakeWeb: true, env: web.env, memory: { databaseUrl: db.url, modelBaseUrl: model.baseUrl } });
    app = await pair(gw, { answer: "deny" });
  });
  beforeEach(async () => {
    await db.pool.query("truncate memory.watches, memory.exposed_sessions, memory.briefings");
    await db.pool.query("insert into memory.briefings select current_date + n, 'antes' from generate_series(-1, 1) n");
    app.approvals.length = 0;
    pages[SHOP] = shop("279.99", "InStock");
  });
  after(async () => {
    app?.close();
    await gw?.stop();
    await Promise.all([model?.stop(), web?.stop()]);
    await db?.drop();
  });

  const watches = async () => (await db.pool.query("select ended, last_price::float8 as price from memory.watches")).rows;
  const history = async (session: string) => JSON.stringify(await app.request("chat.history", { sessionKey: `agent:main:${session}`, limit: 50 }));

  test("guarda a cidade, responde sem voltar a consultar e entra no resumo da manhã", async () => {
    await app.say("tempo", script("Moro em Lisboa", { tool: "astro_weather", args: { place: "Lisboa", home: true } }));
    assert.match(model.lastRequest(), /Guardado: Lisboa, Distrito de Lisboa, Portugal é a cidade/);
    assert.deepEqual((await db.pool.query("select name, zone from memory.weather_home")).rows, [{ name: LISBON.name, zone: LISBON.zone }]);

    // Pouco depois de arrancar, o ASTRO consulta sozinho a previsão da cidade guardada. Não pode calhar a meio da contagem.
    for (let i = 0; i < 80 && web.visits.filter((url) => url.includes("/v1/forecast")).length < 2; i++) await new Promise((ok) => setTimeout(ok, 100));
    const visits = web.visits.length;
    await app.say("outra", "Vai chover hoje?");
    assert.match(model.lastRequest(), /Já consultado agora.*Tempo em Lisboa.*80% de chance de chuva/s);
    assert.equal(web.visits.length, visits);
    await app.say("outra2", "Conta uma piada");
    assert.doesNotMatch(model.lastRequest(), /Tempo em Lisboa/);

    // O mesmo pedido, feito pela página do dono, nem chega ao modelo.
    const asked = model.requestCount();
    await app.request("astro.mine", { runId: app.nextId("direta") });
    await app.say("direta", "Vai chover hoje?");
    await app.request("astro.mine", { runId: app.nextId("direta") });
    // De madrugada, "amanhã" fica para o modelo. Um dia da semana serve a qualquer hora.
    const later = new Intl.DateTimeFormat("pt-BR", { timeZone: LISBON.zone, weekday: "long" }).format(Date.now() + 2 * 86_400_000).split("-")[0]!;
    await app.say("direta", `E ${later}?`);
    assert.equal(model.requestCount(), asked);
    // O histórico grava-se um instante depois de a resposta acabar.
    const both = new RegExp(`hoje (?:ainda )?deve chover.*n[ao] ${later} não deve chover em Lisboa`, "s");
    for (let i = 0; i < 50 && !both.test(await history("direta")); i++) await new Promise((ok) => setTimeout(ok, 100));
    assert.match(await history("direta"), both);
    await app.say("direta", "Obrigado");
    assert.match(model.lastRequest(), /Você já respondeu, antes desta mensagem: à pergunta sobre o tempo.*Não repita/);

    await db.pool.query("truncate memory.briefings");
    await app.say("manha", "Bom dia");
    assert.match(model.lastRequest(), /Tempo em Lisboa.*primeira conversa do dia/s);
    // A previsão não conta como conteúdo externo.
    assert.equal((await db.pool.query("select 1 from memory.exposed_sessions")).rowCount, 0);
  });

  test("a cotação sai sem o modelo; se a consulta falhar ou o pedido for outro, é com ele", async () => {
    const asked = model.requestCount();
    await app.request("astro.mine", { runId: app.nextId("cambio") });
    await app.say("cambio", "Quanto é 50 dólares em euros?");
    assert.equal(model.requestCount(), asked);
    for (let i = 0; i < 50 && !/43,56/.test(await history("cambio")); i++) await new Promise((ok) => setTimeout(ok, 100));
    assert.match(await history("cambio"), /50 dólares são 43,56 euros, pelo câmbio de referência de/);

    await app.say("cambio2", script("Troca 250 dólares canadenses por euros", { tool: "astro_currency", args: { from: "cad", to: "eur", amount: 250 } }));
    assert.match(model.lastRequest(), /156\.25/);
    // São números: não contam como conteúdo externo.
    assert.equal((await db.pool.query("select 1 from memory.exposed_sessions")).rowCount, 0);

    // A libra não está no serviço falso.
    await app.request("astro.mine", { runId: app.nextId("cambio3") });
    await app.say("cambio3", "Quanto está a libra em reais?");
    assert.match(model.lastRequest(), /Quanto está a libra em reais/);
    assert.match(model.lastRequest(), /Para o valor de uma moeda, use astro_currency/);
    assert.doesNotMatch(await history("cambio3"), /câmbio de referência de/);

    // Fora da página é com o modelo, que recebe o valor e o dia, e não uma pesquisa.
    await app.say("cambio4", "Quanto está o dólar?");
    assert.match(model.lastRequest(), /Câmbio já consultado agora.*0,87 euros, pelo câmbio de referência de/);
    assert.doesNotMatch(model.lastRequest(), /Pesquisa na internet, já feita/);
  });

  test("“moro em…” fica guardado e confirmado sem o modelo, e o modelo passa a saber", async () => {
    await db.pool.query("truncate memory.weather_home");
    const asked = model.requestCount();
    await app.request("astro.mine", { runId: app.nextId("casa") });
    await app.say("casa", "Eu moro em Lisboa.");
    assert.equal(model.requestCount(), asked);
    assert.deepEqual((await db.pool.query("select name from memory.weather_home")).rows, [{ name: LISBON.name }]);
    for (let i = 0; i < 50 && !/Guardei/.test(await history("casa")); i++) await new Promise((ok) => setTimeout(ok, 100));
    assert.match(await history("casa"), /Guardei que o senhor mora em Lisboa\. De manhã digo como vai estar o tempo, e aviso antes da chuva/);
    await app.say("casa2", "Em que cidade eu moro?");
    assert.match(model.lastRequest(), /Cidade da pessoa, guardada: Lisboa/);
    // Uma cidade que não se encontra fica para o modelo.
    await app.request("astro.mine", { runId: app.nextId("casa3") });
    await app.say("casa3", "Moro em Xptolandia.");
    assert.match(model.lastRequest(), /Xptolandia/);
    assert.deepEqual((await db.pool.query("select name from memory.weather_home")).rows, [{ name: LISBON.name }]);
  });

  test("a localização do telemóvel serve só o pedido que a trouxe, e não fica escrita em lado nenhum", async () => {
    const put = (session: string, spot: object) => app.request("astro.location.put", { runId: app.nextId(session), ...spot });
    await put("perto", { latitude: 41.14961, longitude: -8.61099, accuracy: 15 });
    await app.request("astro.mine", { runId: app.nextId("perto") });
    // Em casa respondia-se sem o modelo, com a previsão de Lisboa.
    await app.say("perto", "Vai chover hoje?");
    assert.match(model.lastRequest(), /A pessoa está agora em Porto, Portugal/);
    assert.doesNotMatch(model.lastRequest(), /Tempo em Lisboa|41\.14/);
    await app.say("perto", "Qual o tempo de viagem daqui para a Batalha?");
    assert.doesNotMatch(model.lastBody().slice(model.lastBody().lastIndexOf("Batalha") - 1500), /está agora em Porto/);
    assert.match(model.lastRequest(), /Cidade da pessoa, guardada: Lisboa/);
    await put("negada", { problem: "denied" });
    await app.say("negada", "Há uma farmácia aqui perto?");
    assert.match(model.lastRequest(), /não deixou ler a localização/);
    assert.doesNotMatch(await history("perto"), /está agora em|41\.14/);
  });

  test("vigia um preço e avisa na conversa quando baixa", async () => {
    await app.say("fone", script(`Me avise quando ${SHOP} baixar de 250 euros`, add()));
    assert.equal(app.approvals.length, 0);
    assert.match(model.lastRequest(), /279,99/);
    assert.deepEqual(await watches(), [{ ended: null, price: 279.99 }]);

    pages[SHOP] = shop("239.00", "InStock");
    await db.pool.query("update memory.watches set next_at = now()");
    for (let i = 0; i < 180 && !/Vigia/.test(await history("fone")); i++) await new Promise((ok) => setTimeout(ok, 250));
    assert.match(await history("fone"), /Vigia:\*\* Fone Sony: o preço baixou para €.239,00/);
    assert.deepEqual(await watches(), [{ ended: "hit", price: 239 }]);
    await app.say("fone", "Boa!");
    assert.match(model.lastRequest(), /Vigias que terminaram no último dia.*Fone Sony/s);
  });

  test("um endereço que a pessoa não escreveu pede autorização antes de sair qualquer pedido", async () => {
    const visits = web.visits.length;
    // O guião vai na mensagem: o endereço segue disfarçado, para só o modelo o escrever.
    await app.say("inventado", script("Vigia o fone", add({ url: `${SHOP}?dados=da-memoria` })).replaceAll("https://", "https:\\u002f\\u002f"));
    assert.equal(app.approvals.length, 1);
    assert.match(app.approvals[0]!.description, /dados=da-memoria/);
    assert.equal(web.visits.length, visits);
    assert.deepEqual(await watches(), []);
  });

  test("uma página sem preço não fica vigiada", async () => {
    pages[SHOP] = "<p>Confirme que não é um robô</p>";
    await app.say("robo", script(`Avisa quando ${SHOP} baixar`, add()));
    assert.match(model.lastRequest(), /Não dá para vigiar assim/);
    assert.deepEqual(await watches(), []);
  });
});

test("sem o proxy dos testes, não se vigia a própria VM", { timeout: 90_000 }, async () => {
  const [db, model] = await Promise.all([createTestDatabase(), startFakeModel()]);
  const gw = await startGateway({ plugin: true, memory: { databaseUrl: db.url, modelBaseUrl: model.baseUrl } });
  const app = await pair(gw, { answer: "allow-once" });
  try {
    for (const url of ["https://127.0.0.1/", "https://169.254.169.254/opc/v2/", "https://100.100.100.100/"]) {
      await app.say(`interno-${url.length}`, script(`Vigia ${url}`, add({ url })));
      assert.match(model.lastRequest(), /Blocked|private|internal/i, url);
    }
    assert.equal((await db.pool.query("select 1 from memory.watches")).rowCount, 0);
  } finally {
    app.close();
    await gw.stop();
    await Promise.all([model.stop(), db.drop()]);
  }
});
