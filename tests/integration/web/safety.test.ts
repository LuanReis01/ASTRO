import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { createTestDatabase, type TestDatabase } from "../../../packages/memory/test/db/database.ts";
import { startFakeGoogle } from "../fake-google.ts";
import { answer, script, startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { pair as pairClient } from "../paired.ts";
import { IPHONE, PC, type Screen } from "./browser.ts";

const SHOTS = process.env["ASTRO_SHOTS"];
const PIN = "570264";
const mail = (to: string) => ({ tool: "astro_mail_send", args: { to: [to], subject: "Jantar", body: "Consigo ir na sexta." } });

describe("autorizar mais tarde, PIN e paragem de emergência na página", { timeout: 240_000 }, () => {
  let db: TestDatabase;
  let google: Awaited<ReturnType<typeof startFakeGoogle>>;
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let gw: Gateway;
  const browsers: Browser[] = [];
  let phone: Page;
  let pc: Page;

  const open = async (screen: Screen) => {
    const browser = await screen.launch();
    browsers.push(browser);
    const context = await browser.newContext(screen.options);
    context.setDefaultTimeout(20_000);
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${gw.port}/astro/`);
    await page.getByRole("button", { name: "Pedir código" }).click();
    await gw.cli("pair", (await page.locator(".command").innerText()).split(" ").at(-1)!, "--yes");
    await page.getByLabel("Mensagem", { exact: true }).waitFor();
    return page;
  };
  const write = async (page: Page, text: string) => {
    await page.getByLabel("Mensagem", { exact: true }).fill(text);
    await page.getByRole("button", { name: "Enviar", exact: true }).click();
  };
  const reply = (page: Page, text: string | RegExp) => page.locator(".reply:not(.live)", { hasText: text });
  const shot = async (page: Page, name: string) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, `${name}.png`), animations: "disabled" });
  };
  const audit = () => readFileSync(join(gw.dataDir, "audit.jsonl"), "utf8");
  const facts = async () => (await db.pool.query("select content from memory.facts")).rows.map((f) => f.content);

  before(async () => {
    [db, google, model] = await Promise.all([createTestDatabase(), startFakeGoogle(), startFakeModel()]);
    gw = await startGateway({ plugin: true, memory: { databaseUrl: db.url, modelBaseUrl: model.baseUrl }, env: google.env });
  });
  after(async () => {
    await Promise.all(browsers.map((b) => b.close()));
    await gw?.stop();
    await Promise.all([model?.stop(), google?.stop(), db?.drop()]);
  });

  test("sem ninguém para responder, os pedidos ficam à espera e a página mostra-os", async () => {
    await gw.say("casa", script("Gosto de coentros", { tool: "astro_memory_save", args: { content: "Gosta de coentros", kind: "preference", origin: "user" } }));
    const { rows: [fact] } = await db.pool.query("select id from memory.facts");
    await gw.say("casa", script("Responda", mail("ana@example.com")));
    assert.match(model.lastRequest(), /approval unavailable|não respondeu/i);
    await gw.say("casa", script("Responda", mail("rui@example.com")));
    await gw.say("casa", script("Esquece", { tool: "astro_memory_forget", args: { id: fact.id, content: "Gosta de coentros" } }));
    assert.equal(google.sent().length, 0);
    phone = await open(IPHONE);
    await phone.getByText("3 pedidos esperam a sua autorização.").waitFor();
    await shot(phone, "iphone-pedidos-aviso");
    await phone.getByRole("button", { name: "Ver", exact: true }).click();
    await phone.getByText("ana@example.com").waitFor();
    await shot(phone, "iphone-pedidos");
  });

  test("autorizar mais tarde envia uma vez, recusar não envia", async () => {
    const card = (text: string) => phone.locator("section.approval", { hasText: text });
    await card("ana@example.com").getByRole("button", { name: "Autorizar uma vez" }).click();
    await phone.getByText("Pronto, feito.").waitFor();
    assert.equal(google.sent().length, 1);
    await card("rui@example.com").getByRole("button", { name: "Recusar" }).click();
    await phone.getByText("Recusado.").waitFor();
    assert.equal(google.sent().length, 1);
    assert.match(audit(), /"tool":"astro_mail_send","level":2,"outcome":"confirm:later"/);
  });

  test("apagar pede o PIN, que se cria ali, e um PIN fácil não serve", async () => {
    const card = phone.locator("section.approval", { hasText: "Gosta de coentros" });
    const fill = async (pin: string, again = pin) => {
      await card.getByLabel("PIN novo").fill(pin);
      await card.getByLabel("Repita o PIN").fill(again);
      await card.getByRole("button", { name: "Autorizar" }).click();
    };
    await fill("123456");
    await card.getByText("Escolha 6 números menos óbvios").waitFor();
    await fill(PIN, "570265");
    await card.getByText("não são iguais").waitFor();
    assert.deepEqual(await facts(), ["Gosta de coentros"]);
    await fill(PIN);
    await phone.getByText("Pronto, feito.").waitFor();
    assert.deepEqual(await facts(), []);
    await phone.getByText("Nada à espera.").waitFor();
    assert.doesNotMatch(readFileSync(join(gw.dataDir, "pin.json"), "utf8") + audit(), new RegExp(PIN));
    await phone.getByRole("button", { name: "Voltar à conversa" }).click();
  });

  test("o ASTRO fica a saber, na mesma conversa, o que se decidiu", async () => {
    await gw.say("casa", "E então?");
    assert.match(model.lastRequest(), /Autorizado mais tarde, e já feito: astro_mail_send.*ana@example\.com.*Recusado: astro_mail_send.*rui@example\.com/s);
  });

  test("com o PIN errado, um pedido de nível 3 não passa; com o certo, passa", async () => {
    pc = await open(PC);
    await gw.say("casa", script("Gosto de favas", { tool: "astro_memory_save", args: { content: "Gosta de favas", kind: "preference", origin: "user" } }));
    const { rows: [fact] } = await db.pool.query("select id from memory.facts");
    await write(pc, script("Esqueça as favas", { tool: "astro_memory_forget", args: { id: fact.id, content: "Gosta de favas" } }));
    const card = pc.getByRole("alertdialog");
    await card.locator('input[name="pin"]').fill("000001");
    await card.getByRole("button", { name: "Autorizar uma vez" }).click();
    await card.getByText("PIN errado. Restam 4 tentativas.").waitFor();
    await shot(pc, "pc-pin");
    assert.deepEqual(await facts(), ["Gosta de favas"]);
    await card.locator('input[name="pin"]').fill(PIN);
    await card.getByRole("button", { name: "Autorizar uma vez" }).click();
    await card.waitFor({ state: "detached" });
    await pc.getByRole("button", { name: "Enviar", exact: true }).waitFor();
    assert.deepEqual(await facts(), []);
  });

  test("“Parar tudo” interrompe a resposta e trava tudo, em todos os aparelhos, até se digitar o PIN", async () => {
    await write(pc, answer("Conta até cem", { text: Array.from({ length: 200 }, (_, i) => `n${i}`).join(" "), pauseMs: 100 }));
    await pc.locator(".live", { hasText: "n2" }).waitFor();
    await pc.getByRole("button", { name: "Parar tudo" }).click();
    await pc.getByText("Resposta interrompida.").waitFor();
    await Promise.all([pc, phone].map((page) => page.getByText("O ASTRO está parado.").waitFor()));
    assert.ok(existsSync(join(gw.dataDir, "pausa")));
    assert.equal((await gw.invoke("sessions_list")).status, 403);

    const before = model.requestCount();
    await write(pc, "Estás aí?");
    await reply(pc, "Estou parado").waitFor();
    assert.equal(model.requestCount(), before);
    await shot(pc, "pc-parado");

    await phone.getByRole("button", { name: "Voltar a ligar" }).click();
    await phone.locator('input[name="pin"]').fill("000001");
    await phone.getByRole("button", { name: "Voltar a ligar" }).click();
    await phone.getByText("PIN errado").waitFor();
    await shot(phone, "iphone-parado");
    assert.ok(existsSync(join(gw.dataDir, "pausa")));
    await phone.locator('input[name="pin"]').fill(PIN);
    await phone.getByRole("button", { name: "Voltar a ligar" }).click();
    await phone.getByRole("button", { name: "Parar tudo" }).waitFor();
    await shot(phone, "iphone-seguranca");
    await phone.getByRole("button", { name: "Voltar à conversa" }).click();
    await pc.getByText("O ASTRO está parado.").waitFor({ state: "detached" });
    await write(pc, answer("E agora?", { text: "Voltei." }));
    await reply(pc, "Voltei.").waitFor();
    assert.match(model.lastRequest(), /Não cumpra o que foi pedido antes desta mensagem/);
  });

  test("escrever “para tudo” para na hora, sem passar pelo modelo, e anula o que esperava autorização", async () => {
    await write(pc, script("Escreva à Ana", mail("ana@example.com")));
    await pc.getByRole("alertdialog").waitFor();
    const before = model.requestCount();
    await write(phone, "ASTRO, para tudo!");
    await pc.getByRole("alertdialog").waitFor({ state: "detached" });
    await pc.getByText("O ASTRO está parado.").waitFor();
    assert.equal(model.requestCount(), before);
    assert.equal(google.sent().length, 1);
    await pc.getByRole("button", { name: "Voltar a ligar" }).click();
    await pc.getByText("Nada à espera.").waitFor();
    await pc.locator('input[name="pin"]').fill(PIN);
    await pc.getByRole("button", { name: "Voltar a ligar" }).click();
    await pc.getByRole("button", { name: "Parar tudo" }).waitFor();
  });

  test("mudar o PIN pede o atual", async () => {
    await pc.getByRole("button", { name: "Mudar o PIN" }).click();
    const fill = async (current: string) => {
      await pc.getByLabel("PIN atual").fill(current);
      await pc.locator('input[name="pin"]').fill("930175");
      await pc.getByLabel("Repita o PIN novo").fill("930175");
      await pc.getByRole("button", { name: "Guardar" }).click();
    };
    await fill("000001");
    await pc.getByText("PIN errado").waitFor();
    await fill(PIN);
    await pc.getByText("PIN guardado.").waitFor();
    await shot(pc, "pc-seguranca");
  });

  test("um dispositivo com acesso limitado não para, não solta nem autoriza", async () => {
    const guest = await pairClient(gw, { limited: true });
    try {
      for (const method of ["get", "stop", "resume", "pin"]) await assert.rejects(guest.request(`astro.safety.${method}`, { pin: PIN }), /scope|admin/, method);
      for (const method of ["later.decide", "approval.unlock"]) await assert.rejects(guest.request(`astro.${method}`, { pin: PIN }), /scope|admin/, method);
    } finally {
      guest.close();
    }
  });
});
