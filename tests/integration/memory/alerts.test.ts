import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Browser, BrowserContext, CDPSession, Page } from "playwright-core";
import { createTestDatabase, type TestDatabase } from "../../../packages/memory/test/db/database.ts";
import { script, startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { startPushService } from "../push-service.ts";
import { openTalk, PC } from "../web/browser.ts";

const SHOTS = process.env["ASTRO_SHOTS"];
const REMINDER = script("Lembra-me do bolo", { tool: "astro_agenda_create", args: { kind: "reminder", content: "Tirar o bolo do forno", in_minutes: 60 } });

/** Só a inscrição é simulada, porque a verdadeira precisa dos servidores do Google. */
describe("avisos no navegador, com a página aberta ou fechada", { timeout: 180_000 }, () => {
  let db: TestDatabase;
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let push: Awaited<ReturnType<typeof startPushService>>;
  let gw: Gateway;
  let browser: Browser;
  let context: BrowserContext;
  let page: Page;
  let cdp: CDPSession;
  let registrationId = "";
  const errors: string[] = [];

  const origin = () => `http://127.0.0.1:${gw.port}`;
  before(async () => {
    [db, model, push] = await Promise.all([createTestDatabase(), startFakeModel(), startPushService()]);
    gw = await startGateway({ plugin: true, memory: { databaseUrl: db.url, modelBaseUrl: model.baseUrl }, env: push.env });
    browser = await PC.launch();
    context = await browser.newContext(PC.options);
    context.setDefaultTimeout(20_000);
    await context.grantPermissions(["notifications"], { origin: origin() });
    await context.addInitScript((subscription) => {
      const fake = { ...subscription, toJSON: () => subscription, unsubscribe: async () => { localStorage.removeItem("teste"); return true; } };
      PushManager.prototype.getSubscription = async () => (localStorage.getItem("teste") ? fake as unknown as PushSubscription : null);
      PushManager.prototype.subscribe = async (options) => {
        const key = options?.applicationServerKey as Uint8Array;
        if (key.length !== 65 || key[0] !== 4) throw new Error("chave inválida");
        localStorage.setItem("teste", "1");
        return fake as unknown as PushSubscription;
      };
    }, push.subscription);
    page = await context.newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    cdp = await context.newCDPSession(page);
    cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => { registrationId = registrations[0]?.registrationId ?? registrationId; });
    await cdp.send("ServiceWorker.enable");
    await page.goto(`${origin()}/astro/`);
    await page.getByRole("button", { name: "Pedir código" }).click();
    await gw.cli("pair", (await page.locator(".command").innerText()).split(" ").at(-1)!, "--yes");
    await openTalk(page);
  });
  after(async () => {
    await browser?.close();
    await gw?.stop();
    await push?.stop();
    await model?.stop();
    await db?.drop();
  });

  const devices = async () => (await db.pool.query("select endpoint from memory.push_devices")).rows;
  async function next(count: number) {
    for (let i = 0; i < 300 && push.received.length < count; i++) await new Promise((ok) => setTimeout(ok, 100));
    assert.equal(push.received.length, count, gw.log().slice(-2000));
    return push.received[count - 1]!;
  }
  /** Entrega ao navegador o que o ASTRO enviou, como faria o serviço de avisos. */
  const deliver = (data: string) => cdp.send("ServiceWorker.deliverPushMessage", { origin: origin(), registrationId, data });
  const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications())
    .map(({ title, body, data }) => ({ title, body, data: data as unknown })));
  async function shownEventually(title: string) {
    for (let i = 0; i < 50; i++) {
      const found = (await shown()).find((one) => one.title === title);
      if (found) return found;
      await new Promise((ok) => setTimeout(ok, 100));
    }
    throw new Error(`o aviso não apareceu: ${JSON.stringify(await shown())}`);
  }

  test("um botão liga os avisos, e chega logo um para confirmar", async () => {
    await page.getByRole("button", { name: "Receber avisos aqui" }).click();
    await page.getByText("Os lembretes chegam a este dispositivo.").waitFor();
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: join(SHOTS, "pc-avisos.png") });
    }
    const { headers, payload } = await next(1);
    assert.match(headers.authorization ?? "", /^vapid t=/);
    assert.equal(headers["content-encoding"], "aes128gcm");
    assert.equal(JSON.parse(payload).text, "Pronto: os avisos chegam aqui.");
    assert.equal(await page.getByRole("alert").count(), 0);
    assert.equal((await devices()).length, 1);
  });

  test("um lembrete sai para o dispositivo à hora marcada, e aparece no ecrã", async () => {
    await page.getByLabel("Mensagem", { exact: true }).fill(REMINDER);
    await page.getByRole("button", { name: "Enviar", exact: true }).click();
    await page.locator(".reply:not(.live)").first().waitFor();
    await db.pool.query("update memory.agenda set next_at = now()");
    const { payload } = await next(2);
    const { title, text, sessionKey } = JSON.parse(payload);
    assert.deepEqual([title, text], ["Lembrete", "Tirar o bolo do forno"]);
    await deliver(payload);
    assert.deepEqual(await shownEventually("Lembrete"), { title: "Lembrete", body: "Tirar o bolo do forno", data: sessionKey });
    assert.equal(new URL(page.url()).hash, `#/${encodeURIComponent(sessionKey)}`);
  });

  test("o endereço de um serviço desconhecido é recusado", async () => {
    await page.reload();
    await page.getByText("Os lembretes chegam a este dispositivo.").waitFor();
    const before = await devices();
    // O navegador renova a inscrição ao abrir: se passasse a apontar para outro lado, ficava a antiga.
    await context.addInitScript(() => {
      const evil = { toJSON: () => ({ endpoint: "https://127.0.0.1/x", keys: { p256dh: "a", auth: "b" } }) };
      PushManager.prototype.getSubscription = async () => evil as unknown as PushSubscription;
    });
    const other = await context.newPage();
    const refused = other.waitForEvent("console", (message) => message.text().includes("Os avisos não estão disponíveis agora"));
    await other.goto(`${origin()}/astro/`);
    await refused;
    await other.close();
    assert.deepEqual(await devices(), before);
  });

  // De noite, o ASTRO guarda estes avisos para a manhã.
  const hour = new Date().getHours();
  test("uma avaria do próprio ASTRO chega ao dispositivo", { skip: hour < 8 || hour >= 21 }, async () => {
    const now = Math.floor(Date.now() / 1000);
    writeFileSync(gw.healthFile, JSON.stringify({ at: now, home: false, disk: 41, memory: 62, backup: null, problems: { "voz": now - 720, "copia-chave": now - 60 } }));
    // Só se vê de minuto a minuto.
    for (let i = 0; i < 700 && push.received.length < 3; i++) await new Promise((ok) => setTimeout(ok, 100));
    const { title, text } = JSON.parse((await next(3)).payload);
    assert.deepEqual([title, text], ["Estado do ASTRO", "A voz não responde, por isso só funciono por texto."]);
  });

  test("desativar esquece o dispositivo", async () => {
    await page.getByRole("button", { name: "Desativar" }).click();
    await page.getByRole("button", { name: "Receber avisos aqui" }).waitFor();
    assert.deepEqual(await devices(), []);
    assert.deepEqual(errors, []);
  });
});
