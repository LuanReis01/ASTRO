import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { createTestDatabase, type TestDatabase } from "../../../packages/memory/test/db/database.ts";
import { accountsConfig, rehearseClaude, startFakeClaude } from "../claude-code.ts";
import { answer, startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { pair as pairApp, type Paired } from "../paired.ts";
import { closeTalk, hearing, openTalk } from "./browser.ts";
import { RATE, readWav, startFakeVoice, wav } from "./fake-voice.ts";
import { startServe } from "./serve.ts";

const sound = (name: string) => readWav(readFileSync(join(import.meta.dirname, "som", `${name}.wav`)));
const CALL = sound("astro-que-horas-sao");
const NEXT = sound("e-amanha-vai-chover");

function scene(seconds: number, ...lines: ReadonlyArray<readonly [at: number, line: Float32Array]>): Buffer {
  const out = Float32Array.from({ length: seconds * RATE }, () => (Math.random() - 0.5) * 0.002);
  for (const [at, line] of lines) line.forEach((s, i) => { out[Math.round(at * RATE) + i]! += s; });
  return wav(out);
}

describe("falar com o ASTRO enquanto o Claude ainda responde", { timeout: 400_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), "astro-ao-lado-"));
  const browsers: Browser[] = [];
  const logs: string[] = [];
  let db: TestDatabase;
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let claude: Awaited<ReturnType<typeof startFakeClaude>>;
  let voice: Awaited<ReturnType<typeof startFakeVoice>>;
  let serve: Awaited<ReturnType<typeof startServe>>;
  let gw: Gateway;
  let app: Paired;

  before(async () => {
    [db, model, claude, voice, serve] = await Promise.all([createTestDatabase(), startFakeModel(), startFakeClaude(), startFakeVoice(), startServe()]);
    gw = await startGateway({
      plugin: true, publicOrigin: serve.origin, voiceSocket: voice.socket, memory: { databaseUrl: db.url, modelBaseUrl: model.baseUrl },
      accounts: { config: accountsConfig(model.baseUrl, "claude", "cloudflare"), env: { PATH: claude.path, CLOUDFLARE_API_TOKEN: "x" } },
    });
    serve.to(gw.port);
    answer("Quem pintou a Mona Lisa?", { text: "Foi Leonardo da Vinci." });
    app = await pairApp(gw);
  });
  after(async () => {
    await Promise.all(browsers.map((b) => b.close()));
    app?.close();
    await serve?.stop();
    await gw?.stop();
    await Promise.all([model?.stop(), claude?.stop(), voice?.stop()]);
    await db?.drop();
    rmSync(dir, { recursive: true, force: true });
  });

  const until = async (what: string, ready: () => boolean, seconds = 40) => {
    for (let i = 0; i < seconds * 10; i++) {
      if (ready()) return;
      await new Promise((ok) => setTimeout(ok, 100));
    }
    assert.fail(`${what}: não aconteceu em ${seconds} s. Falas: ${voice.spoken.join(" | ")}. Consola: ${logs.join(" | ")}. Gateway: ${gw.log().split("\n").filter((line) => /astro-|error/i.test(line)).slice(-25).join("\n")}`);
  };

  /** Abre a página a ouvir este som numa conversa nova. */
  async function talk(name: string, sounds: Buffer): Promise<Page> {
    const file = join(dir, `${name}.wav`);
    writeFileSync(file, sounds);
    voice.speakFor(1);
    const screen = hearing(file);
    const browser = await screen.launch();
    browsers.push(browser);
    const page = await (await browser.newContext(screen.options)).newPage();
    page.on("console", (message) => logs.push(message.text()));
    page.on("pageerror", (error) => logs.push(String(error)));
    await page.goto(`${serve.origin}/astro/`);
    await page.getByRole("button", { name: "Pedir código" }).click();
    await gw.cli("pair", (await page.locator(".command").innerText()).split(" ").at(-1)!, "--yes");
    await page.getByRole("button", { name: "Ligar a escuta" }).waitFor();
    await openTalk(page);
    await page.getByRole("button", { name: "Nova conversa" }).last().click();
    await closeTalk(page);
    await page.getByRole("button", { name: "Ligar a escuta" }).click();
    return page;
  }
  const keyOf = (page: Page) => decodeURIComponent(new URL(page.url()).hash.slice(2));
  const count = (line: string, from: number) => voice.spoken.slice(from).filter((one) => one === line).length;

  test("outra pergunta é respondida logo, e a resposta do Claude diz-se depois, uma vez só", async () => {
    const task = rehearseClaude("dois empréstimos", "O segundo empréstimo sai mais barato.", [], 16_000);
    voice.expect(`Astro, compara ${task}.`, "Quem pintou a Mona Lisa?");
    const from = voice.spoken.length;
    const page = await talk("outra", scene(80, [12, CALL], [21, NEXT]));
    await until("responder à segunda", () => count("Foi Leonardo da Vinci.", from) > 0);
    assert.equal(count("O segundo empréstimo sai mais barato.", from), 0, "não esperou pelo Claude");
    await until("dizer a resposta do Claude", () => count("O segundo empréstimo sai mais barato.", from) > 0);
    await page.waitForTimeout(4_000);
    assert.equal(count("O segundo empréstimo sai mais barato.", from), 1);
    assert.equal(count("Foi Leonardo da Vinci.", from), 1);
    assert.equal(claude.requests.filter(({ body }) => body.includes(task) && !body.includes("Leitura")).length, 1, "o Claude só trabalhou uma vez");
    assert.match(model.lastRequest(), /ainda está preparando, à parte/);

    // As duas ficam na mesma conversa, e a cópia desaparece.
    const key = keyOf(page);
    const { messages } = await app.request("chat.history", { sessionKey: key, limit: 50 }) as { messages: unknown[] };
    const said = JSON.stringify(messages);
    assert.match(said, /Foi Leonardo da Vinci/);
    assert.match(said, /sai mais barato/);
    const { sessions } = await app.request("sessions.list", { limit: 100 }) as { sessions: Array<{ key: string }> };
    assert.deepEqual(sessions.filter((one) => one.key.includes(":aparte-")), []);
    // Da próxima vez, o modelo sabe o que se disse ao lado.
    await app.say(key.replace("agent:main:", ""), "E em que museu está?");
    // Continua com o Claude, que estava a trabalhar.
    assert.match(claude.requests.at(-1)!.body, /Você já respondeu.*Mona Lisa/);
    await browsers.at(-1)!.close();
  });

  test("uma correção recomeça o pedido, e a resposta de antes não se ouve", async () => {
    rehearseClaude("duas máquinas", "A de vinte bar.", [], 12_000);
    voice.expect("Astro, compara duas máquinas de café.", "Só até cem euros.");
    const [from, asked] = [voice.spoken.length, claude.requests.length];
    const page = await talk("correcao", scene(80, [12, CALL], [21, NEXT]));
    // Depois de uma resposta interrompida, o OpenClaw acaba a seguinte com uma instrução em vez do texto.
    await until("dizer a resposta", () => count("feito pelo Claude", from) > 0);
    await page.waitForTimeout(14_000);
    assert.equal(count("feito pelo Claude", from), 1);
    assert.equal(count("A de vinte bar.", from), 0, "a resposta interrompida não se ouve");
    assert.doesNotMatch(voice.spoken.slice(from).join(), /reply_to/);
    const works = claude.requests.slice(asked);
    assert.equal(works.length, 2);
    assert.match(works[1]!.body, /Só até cem euros/);
    assert.match(works[1]!.body, /é a continuação da anterior.*duas máquinas/);
    await browsers.at(-1)!.close();
  });

  test("“obrigado” acaba a conversa sem deitar fora a resposta, e “para com isso” pára-a", async () => {
    rehearseClaude("dois telefones", "O segundo tem mais bateria.", [], 14_000);
    voice.expect("Astro, compara dois telefones.", "Obrigado.");
    let from = voice.spoken.length;
    await talk("obrigado", scene(80, [12, CALL], [21, NEXT]));
    await until("despedir-se", () => count("Até já.", from) > 0);
    assert.equal(count("O segundo tem mais bateria.", from), 0);
    await until("dizer a resposta", () => count("O segundo tem mais bateria.", from) > 0);
    await browsers.at(-1)!.close();

    rehearseClaude("dois carros", "O elétrico compensa.", [], 14_000);
    voice.expect("Astro, compara dois carros.", "Para com isso.");
    from = voice.spoken.length;
    const page = await talk("para", scene(80, [12, CALL], [21, NEXT]));
    await until("ouvir os dois", () => voice.heard.length > 0 && /dois carros/.test(JSON.stringify(claude.requests.at(-1))));
    await page.waitForTimeout(18_000);
    assert.equal(count("O elétrico compensa.", from), 0);
    await page.locator(".ear.open").waitFor({ timeout: 5_000 });
    await browsers.at(-1)!.close();
  });

  test("a resposta que chega com a pessoa a falar espera que ela acabe, e não se perde", async () => {
    rehearseClaude("dois seguros", "O primeiro cobre mais.", [], 9_000);
    voice.expect("Astro, compara dois seguros.");
    const from = voice.spoken.length;
    const long = Float32Array.from([...NEXT, ...NEXT, ...NEXT, ...NEXT]);
    const page = await talk("por-cima", scene(80, [12, CALL], [21, long]));
    await page.locator(".said", { hasText: "Compara dois seguros." }).waitFor({ state: "attached" });
    voice.onlyHears("Quem pintou a Mona Lisa?");
    await until("dizer as duas", () => count("Foi Leonardo da Vinci.", from) > 0 && count("O primeiro cobre mais.", from) > 0);
    voice.onlyHears();
    const said = voice.spoken.slice(from);
    assert.ok(said.indexOf("Foi Leonardo da Vinci.") < said.indexOf("O primeiro cobre mais."), said.join(" | "));
    await page.waitForTimeout(3_000);
    assert.equal(count("O primeiro cobre mais.", from), 1);
    await browsers.at(-1)!.close();
  });

  test("o que se leu de fora conta dos dois lados, e só a página do dono pergunta ao lado", async () => {
    const parent = "agent:main:origem";
    await app.say("origem", "Olá");
    const idOf = async (key: string) => (await app.request("sessions.describe", { key }) as { session: { sessionId: string } }).session.sessionId;
    const exposed = async (key: string) => (await db.pool.query("select 1 from memory.exposed_sessions where session_id = $1", [await idOf(key)])).rowCount === 1;
    const open = async (id: string) => {
      const sessionKey = `agent:main:aparte-${id}`;
      await app.request("sessions.create", { key: sessionKey });
      await app.request("astro.aside.begin", { sessionKey, parent, pending: "Olá" });
      return sessionKey;
    };
    const clean = await open("limpa");
    assert.equal(await exposed(clean), false);
    // Leu uma página ao lado: o que disse passa para a conversa, e a marca também.
    await db.pool.query("insert into memory.exposed_sessions (session_id) values ($1)", [await idOf(clean)]);
    await app.request("astro.aside.end", { sessionKey: clean, parent, id: "limpa", question: "E isto?", answer: "Li numa página." });
    assert.equal(await exposed(parent), true);
    assert.equal(await exposed(await open("suja")), true);

    await assert.rejects(app.request("astro.aside.begin", { sessionKey: parent, parent, pending: "" }), /inválida/);
    await assert.rejects(app.request("astro.aside.end", { sessionKey: "agent:main:aparte-x", parent: "agent:pesquisa:subagent:y", id: "x", question: "", answer: "" }), /inválida/);
    const limited = await pairApp(gw, { limited: true });
    await assert.rejects(limited.request("astro.aside.end", { sessionKey: clean, parent, id: "x", question: "a", answer: "b" }), /scope/i);
    limited.close();
  });
});
