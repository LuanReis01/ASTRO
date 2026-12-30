import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { createTestDatabase, type TestDatabase } from "../../../packages/memory/test/db/database.ts";
import { script, startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { pair } from "../paired.ts";
import { openTalk, PC } from "../web/browser.ts";
import { startHouse } from "./house.ts";

const SHOTS = process.env["ASTRO_SHOTS"];

describe("os dispositivos na página, com o Home Assistant real", { timeout: 300_000 }, () => {
  let house: Awaited<ReturnType<typeof startHouse>>;
  let accounts: ReturnType<typeof house.accounts>;
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let db: TestDatabase;
  let gw: Gateway;
  let browser: Browser;
  let page: Page;
  const row = (text: string) => page.locator(".panel .rows > li", { hasText: text });
  const lamp = () => house.asked().filter((one) => one["device"] === "lamp1");
  const shot = async (name: string) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(SHOTS, `${name}.png`), animations: "disabled" });
  };

  before(async () => {
    [house, model, db] = await Promise.all([startHouse(), startFakeModel(), createTestDatabase()]);
    const { out } = await house.cli(["preparar"]);
    for (const line of out.trim().split("\n")) house.env[line.split("=")[0]!] = line.slice(line.indexOf("=") + 1);
    assert.equal((await house.cli(["ligar", "luz"], "teste12\n\n\n")).code, 0);
    accounts = house.accounts();
    gw = await startGateway({
      plugin: true, memory: { databaseUrl: db.url, modelBaseUrl: model.baseUrl },
      env: { ASTRO_HOME_URL: house.url, ASTRO_HOME_TOKEN: house.env["ASTRO_HOME_TOKEN"]!, ASTRO_HOME_SOCKET: accounts.path },
    });
    const app = await pair(gw, { answer: "allow-once" });
    await app.say("casa", script("Cria a rotina Boa noite", { tool: "astro_home_routine", args: {
      action: "save", name: "Boa noite", time: "23:00", days: ["mon", "fri"], steps: [{ do: "device", device: "luz do quarto", on: false }] } }));
    app.close();
    browser = await PC.launch();
    const context = await browser.newContext(PC.options);
    context.setDefaultTimeout(20_000);
    page = await context.newPage();
    await page.goto(`http://127.0.0.1:${gw.port}/astro/`);
    await page.getByRole("button", { name: "Pedir código" }).click();
    await gw.cli("pair", (await page.locator(".command").innerText()).split(" ").at(-1)!, "--yes");
    await openTalk(page);
    await page.getByRole("button", { name: "Dispositivos" }).click();
  }, { timeout: 200_000 });
  after(async () => {
    await browser?.close();
    await gw?.stop();
    await model?.stop();
    accounts?.stop();
    await house?.stop();
    await db?.drop();
  });

  test("a câmera mostra a imagem de agora, só na página, sem o modelo, e o travão impede-o", async () => {
    house.add(["Câmera da entrada", "sp"]);
    await page.getByRole("button", { name: "Fechar Dispositivos" }).click();
    await page.getByLabel("Mensagem", { exact: true }).fill(script("Sincroniza os aparelhos", { tool: "astro_home_sync", args: {} }));
    await page.getByRole("button", { name: "Enviar", exact: true }).click();
    for (let i = 0; i < 200 && !model.lastRequest().includes('"cameras"'); i++) await new Promise((ok) => setTimeout(ok, 100));
    assert.match(model.lastRequest(), /"cameras":\["Câmera da entrada"\]/);
    await page.getByRole("button", { name: "Dispositivos" }).click();
    const camera = row("Câmera da entrada");
    await camera.getByText("Gravando").waitFor();
    assert.ok(!house.asked().some((one) => one["stream"]), "sem um toque, a câmera não é aberta");
    const requests = model.requestCount();
    await camera.getByRole("button", { name: "Ver agora: Câmera da entrada" }).click();
    await camera.getByText(/imagem das \d\d:\d\d/).waitFor();
    const drawn = await camera.locator("canvas").evaluate((canvas: HTMLCanvasElement) =>
      [canvas.width, canvas.height, ...canvas.getContext("2d")!.getImageData(1, 1, 1, 1).data]);
    assert.deepEqual(drawn.slice(0, 2), [320, 180]);
    assert.ok(drawn[4]! > 200 && drawn[2]! < 60 && drawn[3]! < 60, `azul esperado: ${drawn}`);
    assert.equal(model.requestCount(), requests);
    assert.match(readFileSync(join(gw.dataDir, "audit.jsonl"), "utf8"), /"tool":"astro_home_camera","level":1,"outcome":"allow"/);
    await shot("pc-camera");

    const opened = house.asked().filter((one) => one["stream"]).length;
    writeFileSync(join(gw.dataDir, "brake"), "");
    await camera.getByRole("button", { name: "Atualizar: Câmera da entrada" }).click();
    await camera.getByRole("alert").getByText("não mandou a imagem").waitFor();
    rmSync(join(gw.dataDir, "brake"));
    assert.equal(house.asked().filter((one) => one["stream"]).length, opened);
  });

  test("um toque acende e apaga a luz, sem o modelo, e o estado é o do aparelho", async () => {
    const light = page.getByRole("switch", { name: "Luz do quarto" });
    await light.waitFor();
    const was = await light.getAttribute("aria-checked");
    const requests = model.requestCount();
    const orders = lamp().length;
    await light.click();
    await page.locator(`[role="switch"][aria-label="Luz do quarto"][aria-checked="${was !== "true"}"]:enabled`).waitFor();
    assert.ok(lamp().length > orders);
    if (was === "true") await light.click();
    await row("Luz do quarto").getByText(/^Ligada/).waitFor();
    await page.getByLabel("Brilho: Luz do quarto").fill("30");
    await row("Luz do quarto").getByText(/^Ligada, (29|30|31)%$/).waitFor();
    assert.equal(model.requestCount(), requests);
    assert.match(readFileSync(join(gw.dataDir, "audit.jsonl"), "utf8"), /"tool":"astro_home_set","level":1,"outcome":"confirm:page"/);
    await shot("pc-dispositivos");
  });

  test("uma rotina corre com um toque, e apagá-la pede outro", async () => {
    const routine = row("Boa noite");
    await routine.getByText("Toda semana, seg., sex. às 23:00").waitFor();
    await routine.getByText("Ver os passos").click();
    await routine.getByText("desligar Luz do quarto").waitFor();
    await routine.getByRole("button", { name: /^Fazer agora/ }).click();
    await page.getByText("Boa noite: feito.").waitFor();
    await row("Luz do quarto").getByText("Desligada").waitFor();
    await routine.getByRole("button", { name: "Apagar" }).click();
    await routine.getByRole("button", { name: "Sim, apagar" }).click();
    await page.getByText("Nenhuma. Peça na conversa").waitFor();
  });
});
