import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { startFakeGoogle } from "../fake-google.ts";
import { answer, script, startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { pair } from "../paired.ts";
import { hearing, openTalk } from "./browser.ts";
import { enrol, OWNER, RATE, readWav, startFakeVoice, STRANGER, wav } from "./fake-voice.ts";
import { startServe } from "./serve.ts";

const PLAIN = readWav(readFileSync(join(import.meta.dirname, "som", "e-amanha-vai-chover.wav")));
const CALL = readWav(readFileSync(join(import.meta.dirname, "som", "astro-que-horas-sao.wav")));
/** De tantos em tantos segundos alguém diz uma frase. O que ela diz combina-se durante o teste, e sem isso é um ruído. */
const EVERY = 9;
const mail = (to: string) => ({ tool: "astro_mail_send", args: { to: [to], subject: "Jantar", body: "Consigo ir na sexta." } });

describe("“eu autorizo” e “eu recuso” numa conversa falada", { timeout: 600_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), "astro-som-"));
  let google: Awaited<ReturnType<typeof startFakeGoogle>>;
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let voice: Awaited<ReturnType<typeof startFakeVoice>>;
  let serve: Awaited<ReturnType<typeof startServe>>;
  let gw: Gateway;
  let browser: Browser;
  let page: Page;

  const until = async (what: string, ready: () => boolean, seconds = 45) => {
    for (let i = 0; i < seconds * 10; i++) {
      if (ready()) return;
      await new Promise((ok) => setTimeout(ok, 100));
    }
    assert.fail(`${what}: não aconteceu em ${seconds} s. Gravações: ${voice.heard.map((one) => (one.length / RATE).toFixed(1)).slice(-8).join(", ")}. Falas: ${voice.spoken.slice(-8).join(" | ").slice(-600)}. No ecrã: ${await page.locator("main").innerText()}`);
  };
  const spoke = (text: string | RegExp, from = 0) => until(`dizer “${String(text)}”`, () => voice.spoken.slice(from).some((line) => typeof text === "string" ? line === text : text.test(line)));
  /** Uma fala inteira, que se pode transcrever por partes. */
  const next = async () => {
    const before = voice.heard.length;
    await until("ouvir uma fala", () => voice.heard.length > before);
    for (let last = 0; last !== voice.heard.length;) {
      last = voice.heard.length;
      await new Promise((ok) => setTimeout(ok, 2_000));
    }
  };
  /** Espera que passe a fala que pode ir a meio, e combina a seguinte. */
  const say = async (text: string) => {
    voice.onlyHears("");
    await next();
    voice.onlyHears(text);
    await next();
    voice.onlyHears("");
  };
  const asks = () => page.getByText("Diga “eu autorizo” ou “eu recuso”");
  const card = () => page.getByRole("alertdialog");

  /** Abre a página num navegador que ouve este ficheiro. */
  const open = async (file: string) => {
    const screen = hearing(file);
    browser = await screen.launch();
    page = await (await browser.newContext(screen.options)).newPage();
    await page.goto(`${serve.origin}/astro/`);
    await page.getByRole("button", { name: "Pedir código" }).click();
    await gw.cli("pair", (await page.locator(".command").innerText()).split(" ").at(-1)!, "--yes");
    await openTalk(page);
    await page.getByRole("button", { name: "Nova conversa" }).first().click();
    await page.getByRole("button", { name: "Ouvir a palavra ASTRO" }).click();
  };

  before(async () => {
    [google, model, voice, serve] = await Promise.all([startFakeGoogle(), startFakeModel(), startFakeVoice(), startServe()]);
    gw = await startGateway({
      plugin: true, publicOrigin: serve.origin, voiceSocket: voice.socket, env: google.env,
      memory: { databaseUrl: "postgres://ninguem@127.0.0.1:1/nada", modelBaseUrl: model.baseUrl },
    });
    serve.to(gw.port);
    const sound = Float32Array.from({ length: 590 * RATE }, () => (Math.random() - 0.5) * 0.002);
    for (let at = 8; at < 580; at += EVERY) CALL.forEach((s, i) => { sound[at * RATE + i]! += s; });
    const file = join(dir, "pc.wav");
    writeFileSync(file, wav(sound));
    // Fica à espera, sem ninguém para responder.
    await gw.say("casa", script("Responda", mail("ana@example.com")));
    await gw.say("casa", script("Responda", mail("rui@example.com")));

    voice.speakFor(0.3);
    await open(file);
    await until("pedir os avisos", () => voice.spoken.length >= 2);
  });
  after(async () => {
    await browser?.close();
    await gw?.stop();
    await Promise.all([serve?.stop(), voice?.stop(), model?.stop(), google?.stop()]);
    rmSync(dir, { recursive: true, force: true });
  });

  test("sem a voz gravada, diz o que se pede e que a falar só se pode recusar", async () => {
    await say(script("Astro, responda à Eva", mail("eva@example.com")));
    await spoke(/^Preciso da sua autorização na tela\. Para valer de boca/);
    await say("Astro, eu autorizo.");
    assert.equal(google.sent().length, 0);
    assert.equal(await card().count(), 1);
    await say("Astro, eu recuso.");
    await card().waitFor({ state: "detached" });
    await enrol(gw);
  });

  test("outra voz não autoriza, e a do dono sim", async () => {
    await say(script("Astro, responda ao Leo", mail("leo@example.com")));
    await asks().waitFor({ timeout: 40_000 });
    voice.isFrom(STRANGER);
    await say("Astro, eu autorizo.");
    await spoke("Não reconheci a sua voz. Repita, por favor.");
    assert.equal(google.sent().length, 0);
    voice.isFrom(OWNER);
    await asks().waitFor({ timeout: 40_000 });
    await say("Eu autorizo.");
    await until("enviar", () => google.sent().length === 1);
    assert.match(google.sent()[0]!.text, /To: leo@example\.com/i);
    await card().waitFor({ state: "detached" });
  });

  test("“tem algo para eu autorizar?” lê os que ficaram à espera, um de cada vez, sem o modelo", async () => {
    const asked = model.requestCount();
    const from = voice.spoken.length;
    await say("Astro, tem algo para eu autorizar?");
    await spoke("Há 2 pedidos à espera. Vou ler um de cada vez.", from);
    await asks().waitFor({ timeout: 40_000 });
    assert.ok(voice.spoken.slice(from).some((line) => line.includes("ana arroba")), voice.spoken.slice(from).join(" | "));
    assert.ok(!voice.spoken.slice(from).some((line) => line.includes("rui arroba")), "o segundo só depois da resposta ao primeiro");
    await say("Eu recuso.");
    await spoke(/rui arroba/, from);
    await asks().waitFor({ timeout: 40_000 });
    await say("Eu autorizo.");
    await until("enviar o segundo", () => google.sent().length === 2);
    assert.match(google.sent()[1]!.text, /To: rui@example\.com/i);
    await spoke("Pronto, feito.", from);
    assert.equal(model.requestCount(), asked);
  });

  test("sem nada à espera, di-lo", async () => {
    const from = voice.spoken.length;
    await say("Astro, tem algo para eu autorizar?");
    await spoke("Não há nada à espera da sua autorização.", from);
  });

  test("“eu autorizo” a meio de uma resposta não a deita fora", async () => {
    const from = voice.spoken.length;
    await say(`Astro, ${answer("Conte uma história", { text: `${"palavra ".repeat(250)}Fim da história.`, pauseMs: 60 })}`);
    await say("Astro, eu autorizo.");
    await spoke("Não há nada à espera da sua autorização.", from);
    await spoke(/Fim da história/, from);
  });

  test("dito logo a seguir a um pedido, também não passa por continuação dele", async () => {
    await browser.close();
    const sound = Float32Array.from({ length: 45 * RATE }, () => (Math.random() - 0.5) * 0.002);
    CALL.forEach((s, i) => { sound[10 * RATE + i]! += s; });
    PLAIN.forEach((s, i) => { sound[Math.round(10.9 * RATE) + CALL.length + i]! += s; });
    const file = join(dir, "logo.wav");
    writeFileSync(file, wav(sound));
    voice.onlyHears();
    voice.expect(`Astro, ${answer("Liga a música.", { text: "Já está a tocar.", pauseMs: 3_000 })}`, "Eu autorizo.");
    const from = voice.spoken.length;
    await open(file);
    await spoke("Não há nada à espera da sua autorização.", from);
    await spoke("Já está a tocar.", from);
    assert.deepEqual(await page.locator(".said").allInnerTexts(), ["Liga a música."]);
  });

  test("quem continua um pedido depois de uma pausa: o modelo sabe que ferramentas o princípio já usou", async () => {
    const app = await pair(gw);
    try {
      const audio = wav(new Float32Array(RATE)).toString("base64");
      const first = app.nextId("partes");
      await app.request("astro.voice.hear", { audio, sendId: first });
      await app.say("partes", script("Veja os compromissos.", { tool: "astro_calendar_list", args: {} }));
      const second = app.nextId("partes");
      await app.request("astro.voice.hear", { audio, sendId: second });
      await app.request("astro.voice.before", { sendId: second, text: "Veja os compromissos.", after: first });
      await app.say("partes", answer("E diga depressa.", { text: "Está tudo bem." }));
      assert.match(model.lastRequest(), /Antes disse: "Veja os compromissos\."[^]*Ficou feito[^[]*\["astro_calendar_list /);
    } finally {
      app.close();
    }
  });
});
