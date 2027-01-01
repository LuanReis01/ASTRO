import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createTestDatabase } from "../../../packages/memory/test/db/database.ts";
import { accountsConfig, startFakeClaude } from "../claude-code.ts";
import { answer, startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { pair } from "../paired.ts";

const LINE = "A minha irmã chama-se Rita e vive em Braga";

async function eventually<T>(gw: Gateway, what: string, look: () => Promise<T | undefined> | T | undefined): Promise<T> {
  for (let i = 0; i < 160; i++) {
    const found = await look();
    if (found !== undefined) return found;
    await new Promise((ok) => setTimeout(ok, 250));
  }
  throw new Error(`${what}: não aconteceu.\n${gw.log().slice(-2000)}`);
}

describe("rever a conversa num OpenClaw real", { concurrency: true, timeout: 110_000 }, () => {
  test("quando a conversa acaba, guarda o que o modelo deixou passar", async () => {
    const [db, model] = await Promise.all([createTestDatabase(), startFakeModel()]);
    const gw = await startGateway({ plugin: true, memory: { databaseUrl: db.url, modelBaseUrl: model.baseUrl } });
    const app = await pair(gw);
    const guest = await pair(gw, { limited: true });
    try {
      answer(`"messages":["${LINE}"]`, {
        anywhere: true,
        text: JSON.stringify({ facts: [{ content: "A irmã chama-se Rita", kind: "fact", quote: "irmã chama-se Rita" }], summary: "Falou da irmã, que vive em Braga.",
          conflicts: [{ known: "A irmã vive em Faro", content: "A irmã vive em Braga", quote: "vive em Braga" }] }),
      });
      await guest.say("visita", "O dono da casa chama-se Zé");
      await db.pool.query("insert into memory.facts (lineage_id, kind, content, dedupe_key, source_type, confidence) values (gen_random_uuid(), 'fact', $1::text, sha256(convert_to($1::text, 'UTF8')), 'user', 1)", ["A irmã vive em Faro"]);
      await app.say("familia", LINE);
      assert.deepEqual((await db.pool.query("select message from memory.heard")).rows, [{ message: LINE }], "só conta o que o dono diz");
      await db.pool.query("update memory.heard set said_at = now() - interval '1 hour'");
      const fact = await eventually(gw, "guardar o facto", async () =>
        (await db.pool.query("select content, source_type from memory.facts where content like '%Rita%'")).rows[0]);
      assert.deepEqual(fact, { content: "A irmã chama-se Rita", source_type: "assistant" });
      assert.doesNotMatch(JSON.stringify(await app.request("sessions.list", { limit: 100 })), /revê/);
      await app.say("outra", "Como se chama a minha irmã?");
      assert.match(model.lastRequest(), /Memória do ASTRO.*A irmã chama-se Rita/s);
      assert.match(model.lastRequest(), /Dúvida na memória.*A irmã vive em Faro.*A irmã vive em Braga.*pergunte em uma frase/s);
      await app.say("outra", "Em Braga");
      assert.match(model.lastRequest(), /já perguntou qual delas vale/);
      const { talks } = await app.request("astro.memory.list", {}) as { talks: { id: string; summary: string }[] };
      assert.deepEqual(talks.map(({ summary }) => summary), ["Falou da irmã, que vive em Braga."]);
      await assert.rejects(guest.request("astro.memory.talk.forget", { id: talks[0]!.id }));
      assert.deepEqual(await app.request("astro.memory.talk.forget", { id: talks[0]!.id }), { forgotten: true });
    } finally {
      guest.close();
      app.close();
      await gw.stop();
      await model.stop();
      await db.drop();
    }
  });

  test("só com a conta Claude, a revisão corre pelo Claude Code e sem ferramentas", async () => {
    const [db, claude] = await Promise.all([createTestDatabase(), startFakeClaude()]);
    const gw = await startGateway({
      plugin: true, accounts: { config: accountsConfig("", "claude"), env: { PATH: claude.path, ASTRO_DATABASE_URL: db.url } },
    });
    const app = await pair(gw);
    try {
      await app.say("familia", LINE);
      await db.pool.query("update memory.heard set said_at = now() - interval '1 hour'");
      const request = await eventually(gw, "pedir a revisão", () => claude.requests.find((r) => r.body.includes("Você revê o que uma pessoa disse")));
      assert.deepEqual(request.tools, []);
      assert.match(request.model, /haiku/);
    } finally {
      app.close();
      await gw.stop();
      await claude.stop();
      await db.drop();
    }
  });

  test("com o gratuito esgotado, a revisão passa ao Haiku", async () => {
    const [db, claude, free] = await Promise.all([createTestDatabase(), startFakeClaude(), startFakeModel()]);
    const gw = await startGateway({
      plugin: true, accounts: {
        config: accountsConfig(free.baseUrl, "claude", "cloudflare"),
        env: { PATH: claude.path, CLOUDFLARE_API_TOKEN: "x", ASTRO_DATABASE_URL: db.url },
      },
    });
    const app = await pair(gw);
    try {
      await app.say("familia", LINE);
      free.exhaust(true);
      await db.pool.query("update memory.heard set said_at = now() - interval '1 hour'");
      const request = await eventually(gw, "pedir a revisão ao Haiku", () => claude.requests.find((r) => r.body.includes("Você revê o que uma pessoa disse")));
      assert.deepEqual(request.tools, []);
      assert.match(request.model, /haiku/);
    } finally {
      app.close();
      await gw.stop();
      await Promise.all([claude.stop(), free.stop()]);
      await db.drop();
    }
  });
});
