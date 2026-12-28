import assert from "node:assert/strict";
import { renameSync, writeFileSync } from "node:fs";
import { after, before, test, describe } from "node:test";
import { createTestDatabase, type TestDatabase } from "../../../packages/memory/test/db/database.ts";
import type { Checked } from "../../../packages/openclaw-watch/src/health.ts";
import { startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { pair, type Paired } from "../paired.ts";

describe("OpenClaw real a dizer como está", { timeout: 120_000 }, () => {
  let db: TestDatabase;
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let gw: Gateway;
  let app: Paired;
  before(async () => {
    [db, model] = await Promise.all([createTestDatabase(), startFakeModel()]);
    await db.pool.query("insert into memory.briefings select current_date + n, 'antes' from generate_series(-1, 1) n");
    gw = await startGateway({ plugin: true, memory: { databaseUrl: db.url, modelBaseUrl: model.baseUrl } });
    app = await pair(gw, { answer: "deny" });
  });
  after(async () => {
    app?.close();
    await gw?.stop();
    await model?.stop();
    await db?.drop();
  });

  const minutesAgo = (n: number) => Math.floor(Date.now() / 1000) - n * 60;
  const check = (over: Partial<Checked>) => {
    writeFileSync(`${gw.healthFile}.novo`, JSON.stringify({ at: minutesAgo(0), home: false, disk: 41, memory: 62, backup: null, problems: {}, ...over }));
    renameSync(`${gw.healthFile}.novo`, gw.healthFile);
  };
  /** As respostas instantâneas entram no histórico logo a seguir ao fim do pedido. */
  async function eventually(session: string, text: RegExp) {
    let seen = "";
    for (let i = 0; i < 40; i++) {
      seen = JSON.stringify(await app.request("chat.history", { sessionKey: `agent:main:${session}`, limit: 20 }));
      if (text.test(seen)) return;
      await new Promise((ok) => setTimeout(ok, 250));
    }
    throw new Error(`não apareceu ${text} em ${seen}`);
  }

  test("responde ao pedido sem chamar o modelo, e o modelo sabe o que foi dito", async () => {
    const before = model.requestCount();
    await app.say("estado", "ASTRO, relatório de sistemas");
    await eventually("estado", /A verificação da VM parou/);
    check({});
    await app.say("estado", "Está tudo funcionando?");
    await eventually("estado", /Todos os sistemas funcionando\. A memória e a voz respondem normalmente\. No servidor, disco em 41% e RAM em 62%\./);
    assert.equal(model.requestCount(), before);

    check({ problems: { voz: minutesAgo(12) } });
    await app.say("estado", "E por quê?");
    assert.match(model.lastRequest(), /O seu próprio estado agora.*Você já o disse na resposta anterior.*A voz não responde.*há 12 minutos/s);
    await app.say("outra", "Conta uma piada");
    assert.doesNotMatch(model.lastRequest(), /O seu próprio estado/);
  });
});
