import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { answer, script, startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { hearing, openTalk } from "./browser.ts";
import { RATE, readWav, startFakeVoice, wav } from "./fake-voice.ts";
import { NAME, startServe, startTailscale } from "./serve.ts";

const SHOTS = process.env["ASTRO_SHOTS"];
const OWNER = "dono@example.com";
const LINE = readWav(readFileSync(join(import.meta.dirname, "som", "e-amanha-vai-chover.wav")));

describe("a janela pequena e os atalhos de teclado do PC", { timeout: 240_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), "astro-teclas-"));
  const errors: string[] = [];
  let gw: Gateway;
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let voice: Awaited<ReturnType<typeof startFakeVoice>>;
  let serve: Awaited<ReturnType<typeof startServe>>;
  let tailscale: Awaited<ReturnType<typeof startTailscale>>;
  let browser: Browser;
  let page: Page;
  let key: string;

  const post = (name: string, body: object, headers: Record<string, string>) =>
    fetch(`http://127.0.0.1:${gw.port}/astro/pc/${name}`, { method: "POST", headers, body: JSON.stringify(body) });
  const press = async (wanted: string) => (await post("atalho", { do: wanted }, { authorization: `Bearer ${key}` })).status;
  const mode = (name: string) => page.locator(`.ear.${name}`).waitFor({ timeout: 20_000 });
  const shot = async (name: string) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, `${name}.png`) });
  };

  before(async () => {
    [model, voice, serve, tailscale] = await Promise.all([startFakeModel(), startFakeVoice(), startServe(), startTailscale({ "100.64.0.1": { login: OWNER }, "100.64.0.2": { login: OWNER } })]);
    gw = await startGateway({
      plugin: true, publicOrigin: serve.origin, voiceSocket: voice.socket, env: { ASTRO_TAILSCALE_SOCKET: tailscale.socket },
      memory: { databaseUrl: "postgres://ninguem@127.0.0.1:1/nada", modelBaseUrl: model.baseUrl },
    });
    serve.to(gw.port);
    // Como o agente ao instalar-se, pelo Tailscale do dono.
    const door = { "x-forwarded-for": "100.64.0.2", "x-forwarded-host": NAME, "tailscale-user-login": OWNER, origin: `https://${NAME}` };
    key = ((await (await post("registar", { name: "PC" }, door)).json()) as { key: string }).key;
    // A mesma frase, sem o nome, de 7 em 7 segundos: sozinha não o chama.
    const sound = Float32Array.from({ length: 200 * RATE }, () => (Math.random() - 0.5) * 0.002);
    for (let at = 7; at < 195; at += 7) LINE.forEach((s, i) => { sound[at * RATE + i]! += s; });
    writeFileSync(join(dir, "pc.wav"), wav(sound));
    answer("E amanhã, será que vai chover?", { text: "Amanhã não chove. Depois de amanhã talvez chova um pouco." });
    const screen = hearing(join(dir, "pc.wav"));
    browser = await screen.launch();
    page = await (await browser.newContext(screen.options)).newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(`${serve.origin}/astro/`);
    await page.getByRole("button", { name: "Pedir código" }).click();
    await gw.cli("pair", (await page.locator(".command").innerText()).split(" ").at(-1)!, "--yes");
    await page.getByRole("button", { name: "Ligar a escuta" }).waitFor();
  });
  after(async () => {
    await browser?.close();
    await gw?.stop();
    await Promise.all([serve?.stop(), voice?.stop(), model?.stop(), tailscale?.stop()]);
    rmSync(dir, { recursive: true, force: true });
  });

  test("só o PC registado carrega em atalhos, e só nos que existem", async () => {
    assert.equal((await post("atalho", { do: "talk" }, { authorization: "Bearer uma-chave-inventada-qualquer" })).status, 401);
    assert.equal((await post("atalho", { do: "talk" }, {})).status, 401);
    assert.equal(await press("apagar"), 400);
  });

  test("encolhida, mostra só o eclipse e as palavras, e ao crescer volta a conversa", async () => {
    await openTalk(page);
    await page.getByLabel("Mensagem", { exact: true }).fill("a meio de escrever");
    await page.setViewportSize({ width: 364, height: 130 });
    await page.locator(".talk.small").waitFor();
    for (const name of ["Mensagem", "Conversas"]) assert.equal(await page.getByLabel(name, { exact: true }).filter({ visible: true }).count(), 0, name);
    await shot("janela-pequena-desligada");
    const { width, height } = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, height: document.querySelector(".stage")!.scrollHeight }));
    assert.ok(width <= 364 && height <= 130, `sai da janela: ${width} x ${height}`);
    await page.setViewportSize({ width: 424, height: 680 });
    assert.equal(await page.getByLabel("Mensagem", { exact: true }).inputValue(), "a meio de escrever");
    await page.waitForTimeout(800);
    assert.equal(await page.evaluate(() => document.documentElement.scrollLeft + document.documentElement.scrollWidth - innerWidth), 0, "a conversa sai da janela");
    await shot("janela-conversa");
    await page.getByLabel("Mensagem", { exact: true }).fill("");
    await page.setViewportSize({ width: 364, height: 130 });
  });

  test("o atalho de falar liga a escuta e ouve sem o nome, e a resposta lê-se na janela pequena", async () => {
    voice.expect("E amanhã, será que vai chover?");
    voice.speakFor(8);
    assert.equal(await press("talk"), 204);
    await mode("hearing");
    await shot("janela-pequena-ouvir");
    await page.locator(".said", { hasText: "E amanhã, será que vai chover?" }).waitFor({ state: "attached" });
    await mode("speaking");
    await page.locator(".small .line", { hasText: "Amanhã não chove." }).waitFor();
    await shot("janela-pequena-falar");
  });

  test("o atalho de parar cala-o a meio da resposta", async () => {
    assert.equal(await press("stop"), 204);
    await page.locator(".ear.speaking").waitFor({ state: "detached", timeout: 2_000 });
    await page.waitForTimeout(1_500);
    assert.equal(await page.locator(".ear.speaking").count(), 0);
  });

  test("um pedido por autorizar vê-se na janela pequena", async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole("button", { name: "Ouvir a palavra ASTRO" }).click();
    await page.getByLabel("Mensagem", { exact: true }).fill(script("Cria um lembrete", { tool: "astro_pc", args: { action: "write", path: "Documentos/x.txt", content: "x" } }));
    await page.getByLabel("Mensagem", { exact: true }).press("Enter");
    await page.getByRole("button", { name: /^Autorizar/ }).first().waitFor();
    await page.setViewportSize({ width: 364, height: 130 });
    await shot("janela-pequena-autorizar");
    assert.ok((await page.locator(".needs").boundingBox())!.y < 60, "o pedido fica por baixo do que se vê");
  });

  test("a página não teve erros", () => assert.deepEqual(errors, []));
});
