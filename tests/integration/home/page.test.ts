import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { script, startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { IPHONE, openTalk } from "../web/browser.ts";
import { startHouse } from "./house.ts";

const SHOTS = process.env["ASTRO_SHOTS"];
const PASSWORD = "senha-falsa-unica-42";

describe("ligar as contas da casa na página, sem terminal", { timeout: 300_000 }, () => {
  let house: Awaited<ReturnType<typeof startHouse>>;
  let accounts: ReturnType<typeof house.accounts>;
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let gw: Gateway;
  let browser: Browser;
  let page: Page;
  const card = () => page.locator("section.link");
  const ask = async (text: string, link: string) => {
    await page.getByLabel("Mensagem", { exact: true }).fill(script(text, { tool: "astro_home_sync", args: { link } }));
    await page.getByRole("button", { name: "Enviar", exact: true }).click();
    await card().waitFor();
  };
  const shot = async (name: string) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, `${name}.png`), animations: "disabled" });
  };

  before(async () => {
    [house, model] = await Promise.all([startHouse(), startFakeModel()]);
    const { out } = await house.cli(["preparar"]);
    for (const line of out.trim().split("\n")) house.env[line.split("=")[0]!] = line.slice(line.indexOf("=") + 1);
    accounts = house.accounts();
    gw = await startGateway({
      plugin: true, memory: { databaseUrl: "postgres://ninguem@127.0.0.1:1/nada", modelBaseUrl: model.baseUrl },
      env: { ASTRO_HOME_URL: house.url, ASTRO_HOME_TOKEN: house.env["ASTRO_HOME_TOKEN"]!, ASTRO_HOME_SOCKET: accounts.path },
    });
    browser = await IPHONE.launch();
    const context = await browser.newContext(IPHONE.options);
    context.setDefaultTimeout(20_000);
    page = await context.newPage();
    await page.goto(`http://127.0.0.1:${gw.port}/astro/`);
    await page.getByRole("button", { name: "Pedir código" }).click();
    await gw.cli("pair", (await page.locator(".command").innerText()).split(" ").at(-1)!, "--yes");
    await openTalk(page);
  }, { timeout: 200_000 });
  after(async () => {
    await browser?.close();
    await gw?.stop();
    await model?.stop();
    accounts?.stop();
    await house?.stop();
  });

  test("Smart Life: corrige um código errado, lê o QR e diz o que encontrou", async () => {
    await ask("Liga o Smart Life", "smartlife");
    await card().getByLabel("Código do usuário").fill("errado");
    await card().getByRole("button", { name: "Continuar" }).click();
    await card().getByRole("alert").getByText("não aceitou esse código").waitFor();
    await card().getByLabel("Código do usuário").fill("teste12");
    await card().getByRole("button", { name: "Continuar" }).click();
    await card().getByRole("img", { name: /Código QR/ }).waitFor();
    await shot("casa-qr");
    // Carregou sem ter lido: aparece outro código.
    await card().getByRole("button", { name: "Já confirmei" }).click();
    await card().getByText("Ainda não ficou autorizado").waitFor();
    await card().getByRole("button", { name: "Já confirmei" }).click();
    await card().getByText("Encontrei: Luz do quarto").waitFor();
    await shot("casa-pronto");
    await card().getByRole("button", { name: "Fechar" }).click();
    await card().waitFor({ state: "detached" });
  });

  test("Smart Life: religar usa o código guardado, mesmo depois de o serviço reiniciar, e só falta ler o QR", async () => {
    // O Home Assistant demora uns segundos a gravar a conta no disco.
    await new Promise((ok) => setTimeout(ok, 3_000));
    accounts.stop();
    accounts = house.accounts();
    await new Promise((ok) => setTimeout(ok, 1_000));
    house.forget();
    await ask("Liga outra vez o Smart Life", "smartlife");
    await card().getByRole("img", { name: /Código QR/ }).waitFor();
    assert.deepEqual(house.asked().map(({ user_code }) => user_code), ["teste12"]);
    assert.ok(!(await page.content()).includes("teste12") && !model.lastRequest().includes("teste12"));
    await card().getByRole("button", { name: "Já confirmei" }).click();
    await card().getByText("Encontrei: Luz do quarto").waitFor();
    await card().getByRole("button", { name: "Fechar" }).click();
    await card().waitFor({ state: "detached" });
  });

  test("acende sem chamar o modelo, regista a decisão, e o modelo sabe-o na mensagem seguinte", async () => {
    const write = async (text: string) => {
      await page.getByLabel("Mensagem", { exact: true }).fill(text);
      await page.getByRole("button", { name: "Enviar", exact: true }).click();
    };
    const lamp = () => house.asked().filter((one) => one["device"] === "lamp1").length;
    const started = Date.now();
    await write("Acende a luz do quarto");
    await page.getByText("Acesa.", { exact: true }).waitFor();
    console.log(`Luz acesa e respondida em ${Date.now() - started} ms`);
    assert.deepEqual(model.requestsWith("Acende a luz do quarto"), []);
    const orders = lamp();
    assert.ok(orders > 0);
    const audit = readFileSync(join(gw.dataDir, "audit.jsonl"), "utf8").trim().split("\n").at(-1)!;
    assert.match(audit, /"tool":"astro_home_set","level":1,"outcome":"allow"/);
    await write("Obrigado");
    for (let i = 0; i < 100 && model.requestsWith("Obrigado").length === 0; i++) await new Promise((ok) => setTimeout(ok, 100));
    assert.match(model.lastRequest(), /já cumpriu e respondeu, antes desta mensagem: "Acende a luz do quarto"\. Não repita/);

    // Com o travão puxado, ninguém mexe na luz.
    writeFileSync(join(gw.dataDir, "brake"), "");
    await write("Apaga a luz do quarto");
    await new Promise((ok) => setTimeout(ok, 3000));
    rmSync(join(gw.dataDir, "brake"));
    assert.equal(lamp(), orders);
  });

  test("Alexa: um código errado não estraga nada, e a senha não fica em lado nenhum do ASTRO", async () => {
    await ask("Liga a Alexa", "alexa");
    const enter = async (code: string) => {
      await card().getByLabel("E-mail da Amazon").fill("luan@example.com");
      await card().getByLabel("Senha da Amazon").fill(PASSWORD);
      await card().getByLabel(/6 algarismos/).fill(code);
      if (code === "000000") await shot("casa-alexa");
      await card().getByRole("button", { name: "Ligar", exact: true }).click();
    };
    await enter("000000");
    await card().getByRole("alert").getByText("não aceitou estes dados").waitFor();
    await enter("123 456");
    await card().getByText("Encontrei: Echo do quarto").waitFor();

    // Religar a mesma conta com um código errado deixa a que havia a funcionar.
    await card().getByRole("button", { name: "Fechar" }).click();
    await ask("Liga a Alexa outra vez", "alexa");
    await enter("000000");
    await card().getByRole("alert").getByText("não aceitou estes dados").waitFor();
    assert.match((await house.cli(["testar"])).text, /Alexa: Echo do quarto/);
    await enter("123456");
    await card().getByText("Encontrei: Echo do quarto").waitFor();
    assert.equal((await house.cli(["testar"])).text.match(/Echo do quarto/g)?.length, 1);

    assert.doesNotMatch(await page.content(), new RegExp(PASSWORD));
    assert.doesNotMatch(model.lastRequest(), new RegExp(PASSWORD));
    const home = dirname(gw.dataDir);
    for (const name of readdirSync(home, { recursive: true, encoding: "utf8" })) {
      if (/node_modules/.test(name)) continue;
      const text = (() => { try { return readFileSync(join(home, name), "latin1"); } catch { return ""; } })();
      assert.ok(!text.includes(PASSWORD), name);
    }
  });
});
