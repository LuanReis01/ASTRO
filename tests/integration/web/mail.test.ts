import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { startFakeGoogle } from "../fake-google.ts";
import { script, startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { IPHONE } from "./browser.ts";

const SHOTS = process.env["ASTRO_SHOTS"];
const BODY = `Oi, Ana!\n\n${"Obrigado pelo convite. Consigo ir na sexta, depois do trabalho. ".repeat(12)}\n\nÚltima linha: levo a sobremesa.`;

describe("autorizar um e-mail na página", { timeout: 120_000 }, () => {
  let google: Awaited<ReturnType<typeof startFakeGoogle>>;
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let gw: Gateway;
  let browser: Browser;
  let page: Page;

  before(async () => {
    [google, model] = await Promise.all([startFakeGoogle(), startFakeModel()]);
    gw = await startGateway({ plugin: true, memory: { databaseUrl: "postgres://ninguem@127.0.0.1:1/nada", modelBaseUrl: model.baseUrl }, env: google.env });
    browser = await IPHONE.launch();
    const context = await browser.newContext(IPHONE.options);
    context.setDefaultTimeout(20_000);
    page = await context.newPage();
    await page.goto(`http://127.0.0.1:${gw.port}/astro/`);
    await page.getByRole("button", { name: "Pedir código" }).click();
    await gw.cli("pair", (await page.locator(".command").innerText()).split(" ").at(-1)!, "--yes");
    await page.getByLabel("Mensagem", { exact: true }).waitFor();
  });
  after(async () => {
    await browser?.close();
    await gw?.stop();
    await Promise.all([model?.stop(), google?.stop()]);
  });

  test("mostra o e-mail inteiro, mesmo comprido, e envia o que mostrou", async () => {
    await page.getByLabel("Mensagem", { exact: true }).fill(script("Responda à Ana", { tool: "astro_mail_send", args: { to: ["ana@example.com"], subject: "Jantar", body: BODY } }));
    await page.getByRole("button", { name: "Enviar", exact: true }).click();
    const card = page.getByRole("alertdialog");
    await card.getByText("Última linha: levo a sobremesa.").waitFor();
    const shown = await card.innerText();
    assert.match(shown, /Enviar este e-mail em seu nome\?.*para\s+ana@example\.com.*assunto\s+Jantar.*texto\s+Oi, Ana!/s);
    assert.doesNotMatch(shown, /CORTADO/);
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: join(SHOTS, "iphone-autorizar-email.png"), animations: "disabled" });
    }
    assert.equal(google.sent().length, 0);
    await card.getByRole("button", { name: "Autorizar uma vez" }).click();
    await page.getByRole("button", { name: "Enviar", exact: true }).waitFor();
    assert.equal(google.sent().length, 1);
    assert.equal(Buffer.from(google.sent()[0]!.text.split("\r\n\r\n")[1]!, "base64").toString(), BODY.replaceAll("\n", "\r\n"));
  });
});
