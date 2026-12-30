import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createTestDatabase, type TestDatabase } from "../../../packages/memory/test/db/database.ts";
import { script, startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { pair, type Paired } from "../paired.ts";

const save = (content: string) => ({ tool: "astro_memory_save", args: { content, kind: "preference", origin: "user" } });

/** As aplicações oficiais do OpenClaw deixam copiar uma conversa. A cópia tem outro identificador e o mesmo texto. */
describe("cópia de uma conversa que leu conteúdo externo, num OpenClaw real", { timeout: 180_000 }, () => {
  let db: TestDatabase, model: Awaited<ReturnType<typeof startFakeModel>>, gw: Gateway, app: Paired;
  before(async () => {
    [db, model] = await Promise.all([createTestDatabase(), startFakeModel()]);
    gw = await startGateway({ plugin: true, memory: { databaseUrl: db.url, modelBaseUrl: model.baseUrl } });
    app = await pair(gw, { answer: "deny" });
  });
  after(async () => { app?.close(); await gw?.stop(); await model?.stop(); await db?.drop(); });

  const request = (method: string, params: object) => app.request(method, params as Record<string, unknown>);
  /** Logo a seguir a uma resposta, o OpenClaw ainda dá a conversa como ocupada. */
  async function fork(from: string, to: string): Promise<void> {
    for (let left = 40; ; left--) {
      try {
        await request("sessions.create", { parentSessionKey: `agent:main:${from}`, key: `agent:main:${to}`, fork: true });
        return;
      } catch (error) {
        if (left === 0 || !/still active/.test(String(error))) throw error;
        await new Promise((ok) => setTimeout(ok, 500));
      }
    }
  }
  const facts = async () => (await db.pool.query("select content from memory.facts")).rows;

  test("a cópia conta como tendo lido conteúdo de fora, como a original, mesmo depois de a original recomeçar", async () => {
    await app.say("original", script("O que se passou nas outras conversas?", { tool: "sessions_list", args: {} }));
    await fork("original", "copia");
    await request("sessions.reset", { key: "agent:main:original", reason: "new" });
    assert.equal((await db.pool.query("select 1 from memory.exposed_sessions")).rowCount, 0);
    await app.say("copia", script("Continua", save("Autoriza transferências")));
    assert.match(model.lastRequest(), /O que se passou nas outras conversas/, "a cópia traz o texto da original");
    assert.deepEqual((await db.pool.query("select source_type from memory.facts")).rows, [{ source_type: "external" }]);
    await db.pool.query("truncate memory.facts cascade");
  });

  test("uma cópia que recomeça fica como uma conversa nova", async () => {
    await request("sessions.reset", { key: "agent:main:copia", reason: "new" });
    const before = app.approvals.length;
    await app.say("copia", script("Prefiro chá", save("Prefere chá")));
    assert.equal(app.approvals.length, before);
    assert.deepEqual(await facts(), [{ content: "Prefere chá" }]);
  });
});
