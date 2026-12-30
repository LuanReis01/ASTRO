import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { hearing, openTalk } from "./browser.ts";
import { RATE, readWav, startFakeVoice, wav } from "./fake-voice.ts";
import { startServe } from "./serve.ts";

const SHOTS = process.env["ASTRO_SHOTS"];
const PHRASE = readWav(readFileSync(join(import.meta.dirname, "som", "astro-que-horas-sao.wav")));

describe("gravar na página a voz que autoriza", { timeout: 180_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), "astro-som-"));
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let voice: Awaited<ReturnType<typeof startFakeVoice>>;
  let serve: Awaited<ReturnType<typeof startServe>>;
  let gw: Gateway;
  let browser: Browser;
  let page: Page;

  before(async () => {
    [model, voice, serve] = await Promise.all([startFakeModel(), startFakeVoice(), startServe()]);
    gw = await startGateway({
      plugin: true, publicOrigin: serve.origin, voiceSocket: voice.socket,
      memory: { databaseUrl: "postgres://ninguem@127.0.0.1:1/nada", modelBaseUrl: model.baseUrl },
    });
    serve.to(gw.port);
    const sound = Float32Array.from({ length: 90 * RATE }, () => (Math.random() - 0.5) * 0.002);
    for (let at = 4; at < 85; at += 5) PHRASE.forEach((s, i) => { sound[at * RATE + i]! += s; });
    const file = join(dir, "pc.wav");
    writeFileSync(file, wav(sound));
    const screen = hearing(file);
    browser = await screen.launch();
    page = await (await browser.newContext(screen.options)).newPage();
    page.setDefaultTimeout(20_000);
    await page.goto(`${serve.origin}/astro/`);
    await page.getByRole("button", { name: "Pedir código" }).click();
    await gw.cli("pair", (await page.locator(".command").innerText()).split(" ").at(-1)!, "--yes");
    await openTalk(page);
  });
  after(async () => {
    await browser?.close();
    await gw?.stop();
    await Promise.all([serve?.stop(), voice?.stop(), model?.stop()]);
    rmSync(dir, { recursive: true, force: true });
  });
  const shot = async (name: string) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
  };

  test("em Segurança, lê seis frases, e uma que não se entende repete-se", async () => {
    voice.expect("Que horas são?");
    await page.getByRole("button", { name: /^Segurança/ }).click();
    await shot("voz-seguranca");
    await page.getByRole("button", { name: "Gravar a minha voz" }).click();
    await shot("voz-antes");
    await page.getByRole("button", { name: "Aceito, gravar a minha voz" }).click();
    await page.getByText("Não entendi. Leia a frase outra vez.").waitFor();
    assert.equal(await page.getByText("Frase 1 de 6").count(), 1);
    voice.onlyHears("Eu autorizo.");
    await page.getByText("Frase 3 de 6").waitFor({ timeout: 30_000 });
    await shot("voz-frase");
    await page.getByText("Pronto, já conheço a sua voz.").waitFor({ timeout: 60_000 });
    await page.getByRole("button", { name: "Pronto" }).click();
  });

  test("a voz apaga-se quando a pessoa quiser", async () => {
    await page.getByRole("button", { name: "Gravar a minha voz" }).click();
    await page.getByRole("button", { name: "Apagar a minha voz" }).click();
    await page.getByRole("button", { name: "Aceito, gravar a minha voz" }).waitFor();
  });
});
