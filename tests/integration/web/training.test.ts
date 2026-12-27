import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Browser, BrowserContext, Page } from "playwright-core";
import { startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { hearing } from "./browser.ts";
import { RATE, readWav, startFakeVoice, wav } from "./fake-voice.ts";
import { startServe } from "./serve.ts";

const SHOTS = process.env["ASTRO_SHOTS"];
const sound = (name: string) => readWav(readFileSync(join(import.meta.dirname, "som", `${name}.wav`)));
/** "Astro" dito quatro vezes pela mesma voz. O modelo geral só reconhece a segunda e a terceira. */
const NAMES = [1, 2, 3, 4].map((n) => sound(`astro-${n}`));
const REQUEST = sound("astro-que-horas-sao");
/** Onde o ecrã pede um pedido inteiro, em vez do nome sozinho. */
const REQUESTS = new Set([6, 7, 14, 15]);
const TOTAL = 16;
const START = 14;

/** As 16 frases, com silêncio entre elas, e no fim o nome dito das formas que o modelo geral não reconhece. */
function lesson(): Buffer {
  let name = 0;
  const parts = Array.from({ length: TOTAL }, (_, i) => (REQUESTS.has(i) ? REQUEST : NAMES[name++ % NAMES.length]!));
  const lines = [new Float32Array(START * RATE), ...parts.flatMap((part) => [part, new Float32Array(1.8 * RATE)])];
  const out = new Float32Array(lines.reduce((sum, line) => sum + line.length, 0) + 90 * RATE);
  let at = 0;
  for (const line of lines) { out.set(line, at); at += line.length; }
  for (at += 12 * RATE; at + 6 * RATE < out.length; at += 9 * RATE) out.set(NAMES[0]!, at);
  return wav(out.map((sample) => sample + (Math.random() - 0.5) * 0.002));
}

describe("treinar a voz do dono na página", { timeout: 240_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), "astro-treino-"));
  const errors: string[] = [];
  let gw: Gateway;
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let voice: Awaited<ReturnType<typeof startFakeVoice>>;
  let serve: Awaited<ReturnType<typeof startServe>>;
  let browser: Browser;
  let context: BrowserContext;
  let page: Page;

  before(async () => {
    [model, voice, serve] = await Promise.all([startFakeModel(), startFakeVoice(), startServe()]);
    gw = await startGateway({
      plugin: true, publicOrigin: serve.origin, voiceSocket: voice.socket,
      memory: { databaseUrl: "postgres://ninguem@127.0.0.1:1/nada", modelBaseUrl: model.baseUrl },
    });
    serve.to(gw.port);
    const file = join(dir, "treino.wav");
    writeFileSync(file, lesson());
    const screen = hearing(file);
    browser = await screen.launch();
    context = await browser.newContext(screen.options);
    page = await context.newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(`${serve.origin}/astro/`);
    await page.getByRole("button", { name: "Pedir código" }).click();
    const code = (await page.locator(".command").innerText()).split(" ").at(-1)!;
    await gw.cli("pair", code, "--yes");
    await page.getByLabel("Mensagem", { exact: true }).waitFor();
  });
  after(async () => {
    await browser?.close();
    await serve?.stop();
    await gw?.stop();
    await voice?.stop();
    await model?.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const shot = async (name: string) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, `${name}.png`) });
  };
  const open = () => page.getByRole("button", { name: "Treinar a minha voz" }).click();

  test("mostra as frases, aprende e diz quantas passou a reconhecer", async () => {
    // A transcrição escreve o nome desta voz de uma forma que o ASTRO não conhece.
    voice.expect(...Array.from({ length: TOTAL }, (_, i) => (REQUESTS.has(i) ? "Austrou, que horas são?" : "Austrou.")));
    await open();
    await shot("treino-inicio");
    await page.getByRole("button", { name: "Começar" }).click();
    await page.getByText(`Frase 1 de ${TOTAL}`).waitFor({ timeout: 13_000 });
    await shot("treino-frase");
    await page.getByText(`Frase 7 de ${TOTAL}`).waitFor({ timeout: 45_000 });
    assert.equal(await page.locator(".phrase").innerText(), "ASTRO, que horas são?");
    const result = page.getByText(/^Aprendi\./);
    await result.waitFor({ timeout: 60_000 });
    await shot("treino-fim");
    const [before, total, now] = (await result.innerText()).match(/\d+/g)!.map(Number) as [number, number, number];
    assert.equal(total, TOTAL);
    assert.ok(before <= 8, `antes reconhecia ${before}`);
    assert.ok(now >= 15, `agora reconhece ${now}`);
    assert.equal(voice.heard.length, TOTAL);
  });

  test("depois, reconhece o nome que antes lhe escapava", async () => {
    await page.getByRole("button", { name: "Pronto" }).click();
    for (let i = 0; i < 20; i++) voice.expect("Austrou.");
    // O microfone de teste recomeça o ficheiro quando se liga outra vez: salta-se o silêncio e as frases.
    await page.getByRole("button", { name: "Ouvir a palavra ASTRO" }).click();
    await page.locator(".ear.hearing").waitFor({ timeout: 30_000 });
  });

  test("o treino fica na VM, vale para outra janela e pode ser esquecido", async () => {
    const other = await context.newPage();
    await other.goto(`${serve.origin}/astro/`);
    await other.getByRole("button", { name: "Treinar a minha voz" }).click();
    await other.getByText("Já conheço a sua voz.").waitFor();
    await other.getByRole("button", { name: "Esquecer a minha voz" }).click();
    await other.getByRole("button", { name: "Começar" }).waitFor();
    await other.reload();
    await other.getByRole("button", { name: "Treinar a minha voz" }).click();
    await other.getByRole("button", { name: "Começar" }).waitFor();
    await other.waitForTimeout(1000);
    assert.equal(await other.getByText("Já conheço a sua voz.").count(), 0);
  });

  test("a página não teve erros", () => assert.deepEqual(errors, []));
});
