import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createTestDatabase, type TestDatabase } from "../../../packages/memory/test/db/database.ts";
import { accountsConfig, startFakeClaude } from "../claude-code.ts";
import { answer, script, startFakeModel } from "../fake-model.ts";
import { startFakeSearch } from "../fake-search.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { pair, type Paired } from "../paired.ts";

/** Quando os pedidos gratuitos do dia acabam a meio de uma conversa. */
describe("passar para a reserva sem se dar por isso", { timeout: 240_000 }, () => {
  let db: TestDatabase;
  let free: Awaited<ReturnType<typeof startFakeModel>>;
  let claude: Awaited<ReturnType<typeof startFakeClaude>>;
  let web: Awaited<ReturnType<typeof startFakeSearch>>;
  let gw: Gateway;
  let app: Paired;

  before(async () => {
    [db, free, claude, web] = await Promise.all([createTestDatabase(), startFakeModel(), startFakeClaude(),
      startFakeSearch([{ url: "https://exemplo.pt/galaxy", title: "Galaxy", excerpts: ["Custa 899 euros."] }])]);
    gw = await startGateway({
      plugin: true, memory: { databaseUrl: db.url, modelBaseUrl: free.baseUrl }, env: web.env,
      accounts: { config: accountsConfig(free.baseUrl, "claude", "cloudflare"), env: { PATH: claude.path, CLOUDFLARE_API_TOKEN: "x" } },
    });
    app = await pair(gw, { answer: "deny" });
  });
  after(async () => {
    app?.close();
    await gw?.stop();
    await Promise.all([free?.stop(), claude?.stop(), web?.stop()]);
    await db?.drop();
  });
  const exposed = async () => (await db.pool.query("select 1 from memory.exposed_sessions")).rowCount;

  test("a meio da conversa, o Claude recebe o que se disse, pesquisa na internet e a conversa fica marcada", async () => {
    await app.say("troca", answer("Vou a Coimbra no sábado", { text: "Boa viagem a Coimbra!" }));
    assert.match(free.lastRequest(), /Vou a Coimbra no sábado/, gw.log().slice(-3000));
    assert.equal(await exposed(), 0);
    free.exhaust(true);
    await app.say("troca", script("E o preço do outro telemóvel?", { tool: "mcp__openclaw__web_search", args: { query: "preço do Galaxy S27" } }));
    const last = claude.requests.at(-1)!;
    assert.match(last.model, /haiku/);
    assert.match(last.body, /Vou a Coimbra no sábado/);
    assert.match(last.body, /Boa viagem a Coimbra!/);
    assert.ok(last.tools.includes("mcp__openclaw__web_search"), last.tools.join());
    assert.match(last.body, /Custa 899 euros/);
    assert.deepEqual(web.searches.map((s) => s["objective"]), ["preço do Galaxy S27 Portugal"]);
    assert.equal(await exposed(), 1);
  });

  test("a pergunta seguinte já vai direita ao Claude, com tudo o que se disse", async () => {
    const tried = free.requestCount();
    await app.say("troca", "E amanhã?");
    const { body } = claude.requests.at(-1)!;
    assert.match(body, /Vou a Coimbra no sábado/);
    assert.match(body, /E o preço do outro/);
    assert.equal(free.requestCount(), tried);
  });
});
