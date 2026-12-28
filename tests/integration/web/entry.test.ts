import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { startGateway, type Gateway } from "../gateway.ts";
import { PC, IPHONE, type Screen, openTalk } from "./browser.ts";
import { startServe, startTailscale } from "./serve.ts";

const OWNER = "dono@example.com";

describe("entrar sem código com o Tailscale", { timeout: 120_000 }, () => {
  const browsers: Browser[] = [];
  let gw: Gateway;
  let serve: Awaited<ReturnType<typeof startServe>>;
  let tailscale: Awaited<ReturnType<typeof startTailscale>>;

  before(async () => {
    [serve, tailscale] = await Promise.all([startServe(), startTailscale({
      "100.64.0.1": { login: OWNER },
      "100.64.0.2": { login: OWNER },
      "100.64.0.3": { login: "outra@example.com" },
      "100.64.0.4": { login: OWNER, tags: ["tag:servidor"] },
    })]);
    gw = await startGateway({ plugin: true, publicOrigin: serve.origin, env: { ASTRO_TAILSCALE_SOCKET: tailscale.socket } });
    serve.to(gw.port);
  });
  after(async () => {
    await Promise.all(browsers.map((b) => b.close()));
    await serve?.stop();
    await gw?.stop();
    await tailscale?.stop();
  });

  async function visit(screen: Screen): Promise<Page> {
    const browser = await screen.launch();
    browsers.push(browser);
    const page = await (await browser.newContext(screen.options)).newPage();
    await page.goto(`${serve.origin}/astro/`);
    return page;
  }
  /** Só com a ligação feita é que se pode enviar. */
  const online = async (page: Page) => {
    // Ao recarregar, a conversa fica como estava: aberta.
    if (!await page.locator(".talk.open").count()) await openTalk(page);
    await page.getByLabel("Mensagem", { exact: true }).fill("Olá");
    await page.locator("button:enabled", { hasText: "Enviar" }).or(page.locator("button[aria-label=Enviar]:enabled")).waitFor({ timeout: 20_000 });
  };
  const askCode = (page: Page) => page.getByRole("button", { name: "Pedir código" });
  /** Pede uma entrada diretamente ao Gateway, como faria um programa na VM ou o Serve. */
  const knock = (headers: Record<string, string>, body = {}) =>
    fetch(`http://127.0.0.1:${gw.port}/astro/entrar`, { method: "POST", headers, body: JSON.stringify(body) }).then((r) => r.status);
  const through = (address: string, login: string) => ({
    origin: "https://astro.teste.ts.net", "x-forwarded-host": "astro.teste.ts.net", "x-forwarded-for": address, "tailscale-user-login": login,
  });

  for (const screen of [PC, IPHONE]) {
    test(`um aparelho do dono entra sozinho e fica registado: ${screen.name}`, async () => {
      serve.from("100.64.0.2", OWNER);
      const page = await visit(screen);
      await online(page);
      // Volta a entrar com a sua própria chave, sem passar outra vez pela entrada.
      let knocks = 0;
      page.on("request", (r) => { if (r.url().endsWith("/entrar")) knocks += 1; });
      await page.reload();
      await online(page);
      assert.equal(knocks, 0);
    });
  }

  const paired = async () => (JSON.parse(await gw.cli("devices", "list", "--json")) as { paired: unknown[] }).paired;

  test("cada aparelho fica na lista", async () => assert.equal((await paired()).length, 2));

  test("um aparelho de outra conta tem de pedir código", async () => {
    serve.from("100.64.0.3", "outra@example.com");
    const page = await visit(PC);
    await askCode(page).click({ timeout: 20_000 });
    const code = (await page.locator(".command").innerText()).split(" ").at(-1);
    // Nem com a ajuda de um aparelho do dono: o código é de outro.
    assert.equal(await knock(through("100.64.0.2", OWNER), { code }), 403);
    assert.equal((await paired()).length, 2);
  });

  test("só aceita quem o Tailscale confirma", async () => {
    assert.equal(await knock(through("100.64.0.2", OWNER)), 200);
    assert.equal(await knock(through("100.64.0.3", OWNER)), 403, "nome do dono num aparelho de outra conta");
    assert.equal(await knock(through("100.64.0.4", OWNER)), 403, "aparelho com etiqueta");
    assert.equal(await knock({ ...through("100.64.0.2", OWNER), origin: "https://mau.example" }), 403, "outro sítio");
    assert.equal(await knock({ ...through("100.64.0.2", OWNER), "tailscale-funnel-request": "?1" }), 403, "Internet pública");
    assert.equal(await knock({}), 403, "sem Tailscale");
    assert.notEqual(await knock(through("100.64.0.9", OWNER)), 200, "endereço desconhecido");
    assert.equal(await knock(through("100.64.0.3", "outra@example.com"), { code: "ABCD-EFGH" }), 403, "aprovar a partir de outra conta");
    assert.notEqual(await knock(through("100.64.0.2", OWNER), { code: "ABCD-EFGH" }), 200, "código que não existe");
  });
});
