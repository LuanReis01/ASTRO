import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createTestDatabase, type TestDatabase } from "../../../packages/memory/test/db/database.ts";
import { newsUrl } from "../../../packages/openclaw-watch/src/feed.ts";
import { rss } from "../../../packages/openclaw-watch/test/fake.ts";
import { accountsConfig, startFakeClaude } from "../claude-code.ts";
import { answer, script, startFakeModel } from "../fake-model.ts";
import { startFakeSearch } from "../fake-search.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { pair, type Paired } from "../paired.ts";

/** Uma conversa aberta há horas, com pesquisas pelo meio: foi numa assim que o ASTRO ficou lento. */
const TURNS = 24;
/** Cerca de 7 mil tokens. Na mesma conversa eram 11 a 16 mil. */
const MOST_LETTERS = 32_000;

describe("rapidez numa conversa longa, com o OpenClaw real", { timeout: 300_000 }, () => {
  let db: TestDatabase;
  let free: Awaited<ReturnType<typeof startFakeModel>>;
  let claude: Awaited<ReturnType<typeof startFakeClaude>>;
  let web: Awaited<ReturnType<typeof startFakeSearch>>;
  let gw: Gateway;
  let app: Paired;
  const size = () => free.lastBody().length + JSON.stringify(free.lastOptions()["tools"]).length;
  /** Quantas voltas deu ao modelo, sem contar o título da conversa. */
  const turns = async (text: string) => {
    await app.say("longa", text);
    return free.requestsWith(text).filter(({ body }) => body.includes("# Project Context") && body.trimEnd().includes(text)).length;
  };

  before(async () => {
    [db, free, claude] = await Promise.all([createTestDatabase(), startFakeModel(), startFakeClaude()]);
    web = await startFakeSearch([{ url: "https://exemplo.pt/", title: "Resultado", excerpts: ["Texto do site. ".repeat(900)] }],
      Object.fromEntries(["Estados Unidos Cuba", "Estados Unidos", "Cuba"].map((topic) => [newsUrl(topic), rss({ title: `Novidade sobre ${topic}`, source: "RTP" })])));
    gw = await startGateway({
      plugin: true, fakeWeb: true, memory: { databaseUrl: db.url, modelBaseUrl: free.baseUrl },
      accounts: { config: accountsConfig(free.baseUrl, "claude", "cloudflare"), env: { PATH: claude.path, CLOUDFLARE_API_TOKEN: "x", ...web.env } },
      env: web.env,
    });
    app = await pair(gw);
    for (let i = 0; i < TURNS; i++) {
      await app.say("longa", i % 4 === 0 ? script(`Vê isto, número ${i}`, { tool: "web_search", args: { query: `assunto ${i}` } }) : answer(`Conta o número ${i}.`, { text: `Resposta ${i}. ${"Uma frase comprida. ".repeat(20)}` }));
    }
  });
  after(async () => {
    app?.close();
    await gw?.stop();
    await Promise.all([free?.stop(), claude?.stop(), web?.stop()]);
    await db?.drop();
  });

  test("o pedido continua pequeno, mesmo depois de reiniciar", async () => {
    await app.say("longa", answer("Gosta de baleias?", { text: "Gosto." }));
    assert.ok(size() < MOST_LETTERS, `o pedido tem ${size()} letras`);
    assert.match(free.lastRequest(), /Resposta 23/);
    app.close();
    await gw.restart();
    app = await pair(gw);
    await app.say("longa", answer("E de golfinhos?", { text: "Também." }));
    assert.ok(size() < MOST_LETTERS, `depois de reiniciar, o pedido tem ${size()} letras`);
    assert.match(free.lastRequest(), /Gosta de baleias/);
  });

  test("as notícias e uma pesquisa respondem-se com uma só volta ao modelo", async () => {
    assert.equal(await turns(answer("Me atualize sobre a situação dos Estados Unidos e de Cuba.", { text: "Hoje houve novidades." })), 1);
    assert.match(free.lastRequest(), /lidas agora para este pedido.*Novidade sobre Cuba/s);
    assert.equal(await turns(answer("Pesquise o preço do arroz em Portugal.", { text: "Custa pouco." })), 1);
    assert.match(free.lastRequest(), /já feita agora para este pedido.*Texto do site/s);
    assert.ok(size() < MOST_LETTERS, `o pedido tem ${size()} letras`);
  });

  test("nunca acaba em “vou pesquisar”", async () => {
    await app.say("longa", answer("E o que dizem dos polvos?", { text: "Vou pesquisar isso para você." }));
    const seen = JSON.stringify(await app.request("chat.history", { sessionKey: "agent:main:longa", limit: 4 }));
    assert.doesNotMatch(seen, /Vou pesquisar/);
  });
});
