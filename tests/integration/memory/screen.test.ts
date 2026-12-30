import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { createTestDatabase, type TestDatabase } from "../../../packages/memory/test/db/database.ts";
import { accountsConfig, startFakeClaude } from "../claude-code.ts";
import { script, startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { pair, type Paired } from "../paired.ts";
import { connectPc, JPEG } from "../pc.ts";

/** Os ficheiros do ASTRO que ficaram com a imagem, em base64 ou em bruto. */
function leftovers(gw: Gateway): string[] {
  const home = dirname(gw.dataDir);
  const traces = [Buffer.from(JPEG.slice(0, 60)), Buffer.from(JPEG, "base64").subarray(0, 40)];
  return readdirSync(home, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => {
      let bytes: Buffer;
      // O Claude Code apaga os seus ficheiros temporários enquanto isto lê.
      try { bytes = readFileSync(file); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error; }
      return traces.some((trace) => bytes.includes(trace));
    });
}

const LOOK = { tool: "astro_screen_look", args: {} };

describe("\"olha para o meu ecrã\" num OpenClaw real", { timeout: 120_000 }, () => {
  let db: TestDatabase;
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let gw: Gateway;
  let app: Paired;
  let pc: Awaited<ReturnType<typeof connectPc>> | undefined;

  before(async () => {
    [db, model] = await Promise.all([createTestDatabase(), startFakeModel()]);
    gw = await startGateway({ plugin: true, memory: { databaseUrl: db.url, modelBaseUrl: model.baseUrl } });
    app = await pair(gw, { answer: "deny" });
  });
  after(async () => {
    pc?.stop();
    app?.close();
    await gw?.stop();
    await model?.stop();
    await db?.drop();
  });

  test("com o PC desligado, diz porque não consegue", async () => {
    await app.say("sem-pc", script("Olha para o meu ecrã", LOOK));
    assert.match(model.lastRequest(), /Nenhum computador com a tela partilhada está ligado/);
  });

  test("a pedido, a imagem chega ao modelo sem mais perguntas, e não fica guardada", async () => {
    pc = await connectPc(gw);
    await app.say("ver", script("O que é isto no meu ecrã?", LOOK));
    assert.deepEqual(pc.asked, [{ command: "screen.snapshot", params: { format: "jpeg", maxWidth: 1600, quality: 75, screenIndex: 0 } }]);
    assert.equal(app.approvals.length, 0);
    assert.ok(model.lastBody().includes(JPEG), "o modelo recebe a imagem");
    assert.doesNotMatch(JSON.stringify(await app.request("chat.history", { sessionKey: "agent:main:ver", limit: 50 })), /9j\/4AAQ/);
    assert.deepEqual(leftovers(gw), []);
    await app.say("ver", "E agora?");
    assert.ok(!model.lastBody().includes(JPEG), "a mensagem seguinte já não leva a imagem");
  });

  test("sem a pessoa pedir, precisa de autorização", async () => {
    await app.say("sozinho", script("Resume este texto", LOOK));
    assert.deepEqual(app.approvals.map((a) => [a.pluginId, a.title]), [["astro-screen", "ASTRO: olhar para a tela do PC?"]]);
    assert.equal(pc!.asked.length, 1);
  });

  test("um dispositivo com acesso limitado não vê o ecrã", async () => {
    const guest = await pair(gw, { limited: true, answer: "allow-once" });
    try {
      await guest.say("visita", script("Olha para o ecrã", LOOK));
      assert.equal(pc!.asked.length, 1);
    } finally {
      guest.close();
    }
  });

  test("do PC, a VM só aceita a imagem: comandos, ficheiros e câmara ficam recusados", async () => {
    const { nodes } = await app.request("node.list", {}) as { nodes: Array<{ nodeId: string; commands: string[] }> };
    const { nodeId, commands } = nodes.find((node) => node.commands.includes("screen.snapshot"))!;
    assert.deepEqual(commands, ["screen.snapshot"]);
    for (const command of ["system.run", "screen.record", "camera.snap", "file.fetch"]) {
      await assert.rejects(app.request("node.invoke", { nodeId, command, params: {}, idempotencyKey: command }), command);
    }
    assert.equal(pc!.asked.length, 1);
  });
});

test("com o Claude Code a responder, a imagem também lhe chega", { timeout: 90_000 }, async () => {
  const [db, claude] = await Promise.all([createTestDatabase(), startFakeClaude()]);
  const gw = await startGateway({ plugin: true, accounts: { config: accountsConfig("", "claude"), env: { PATH: claude.path, ASTRO_DATABASE_URL: db.url } } });
  const app = await pair(gw, { answer: "deny" });
  let pc: Awaited<ReturnType<typeof connectPc>> | undefined;
  try {
    pc = await connectPc(gw);
    await app.say("ver", script("Olha para o meu ecrã", { ...LOOK, tool: "mcp__openclaw__astro_screen_look" }));
    assert.equal(pc.asked.length, 1);
    assert.match(claude.requests.at(-1)!.body, /"type":"image"/);
    // O Claude Code guarda a conversa dele, imagens incluídas (ver docs/adr/0014-ecra-do-pc.md).
    assert.deepEqual(leftovers(gw).filter((file) => !file.includes("/.claude/")), []);
  } finally {
    pc?.stop();
    app.close();
    await gw.stop();
    await claude.stop();
    await db.drop();
  }
});
