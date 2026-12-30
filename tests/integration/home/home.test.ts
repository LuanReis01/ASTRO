import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { script, startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { pair, type Paired } from "../paired.ts";
import { startHouse } from "./house.ts";

const set = ({ light, ...args }: { light?: string; [name: string]: unknown }) => ({ tool: "astro_home_set", args: { ...(light ? { device: light } : {}), ...args } });
const alexa = { tool: "astro_home_alexa", args: { command: "toca samba" } };

describe("a casa, com o Home Assistant e o OpenClaw reais", { timeout: 300_000 }, () => {
  let house: Awaited<ReturnType<typeof startHouse>>;
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let gw: Gateway;
  let app: Paired;
  let accounts: ReturnType<typeof house.accounts>;
  /** O que a última ferramenta respondeu ao modelo. */
  const result = () => model.lastRequest().split("\n").at(-1)!.slice(-600);

  before(async () => {
    [house, model] = await Promise.all([startHouse(), startFakeModel()]);
    const { out } = await house.cli(["preparar"]);
    for (const line of out.trim().split("\n")) house.env[line.split("=")[0]!] = line.slice(line.indexOf("=") + 1);
    accounts = house.accounts();
    gw = await startGateway({
      plugin: true, memory: { databaseUrl: "postgres://ninguem@127.0.0.1:1/nada", modelBaseUrl: model.baseUrl },
      env: { ASTRO_HOME_URL: house.url, ASTRO_HOME_TOKEN: house.env["ASTRO_HOME_TOKEN"]!, ASTRO_HOME_SOCKET: accounts.path },
    });
    app = await pair(gw, { answer: "deny" });
  }, { timeout: 200_000 });
  beforeEach(() => { app.approvals.length = 0; house.forget(); });
  after(async () => {
    app?.close();
    await gw?.stop();
    await model?.stop();
    accounts?.stop();
    await house?.stop();
  });

  test("a primeira preparação não se repete", async () => {
    assert.equal((await house.cli(["preparar"])).code, 1);
  });

  test("sem contas ligadas, diz como se ligam", async () => {
    await app.say("vazia", script("Acende a luz", set({ on: true })));
    assert.match(result(), /astro_home_sync/);
  });

  test("o acesso do ASTRO não liga contas nem mexe nas definições", async () => {
    const request = (method: string, path: string, body?: string) => fetch(`${house.url}${path}`, {
      method, headers: { authorization: `Bearer ${house.env["ASTRO_HOME_TOKEN"]}`, "content-type": "application/json" }, ...(body ? { body } : {}),
    });
    assert.equal((await request("GET", "/api/")).status, 200);
    assert.equal((await request("POST", "/api/config/config_entries/flow", '{"handler":"tuya"}')).status, 401);
  });

  test("Smart Life: um código errado não liga nada, e o certo liga depois de ler o QR", async () => {
    const bad = await house.cli(["ligar", "luz"], "errado\n");
    assert.equal(bad.code, 1);
    assert.match(bad.text, /permission deny/);
    // Na primeira vez carrega em Enter sem ter lido: aparece outro código.
    const good = await house.cli(["ligar", "luz"], "teste12\n\n\n");
    assert.equal(good.code, 0, good.text);
    assert.match(good.text, /Smart Life: Luz do quarto\n/);
    assert.match(good.text, /desligada da tomada \(sem resposta/);
  });

  test("ligar outra vez troca a ligação, sem duplicar as lâmpadas", async () => {
    const again = await house.cli(["ligar", "luz"], "teste12\n\n\n");
    assert.equal(again.code, 0, again.text);
    assert.equal(again.text.match(/Luz do quarto/g)?.length, 1);
  });

  test("Alexa: um código errado é explicado, o certo liga, e a palavra-passe não aparece", async () => {
    const bad = await house.cli(["ligar", "alexa"], "luan@example.com\nsenha-falsa\n000000\n");
    assert.equal(bad.code, 1);
    assert.match(bad.text, /não aceitou estes dados/);
    const good = await house.cli(["ligar", "alexa"], "luan@example.com\nsenha-falsa\n123 456\n");
    assert.equal(good.code, 0, good.text);
    assert.match(good.text, /Alexa: Echo do quarto/);
    assert.doesNotMatch(bad.text + good.text, /senha-falsa/);
    assert.equal((await house.cli(["testar"])).code, 0);
  });

  test("acende com brilho e cor sem perguntar, e só o diz depois de a lâmpada confirmar", async () => {
    await app.say("luz", script("Luz do quarto a meio, azul", set({ light: "luz do quarto", on: true, level: 50, color: "#0000ff" })));
    assert.match(result(), /"on":true,"level":(49|50|51),"color":"#0000ff".*"confirmed":true/);
    assert.equal(app.approvals.length, 0);
    const sent = house.asked().flatMap((one) => (one["device"] === "lamp1" ? one["commands"] as Array<{ code: string }> : []));
    assert.ok(sent.some(({ code }) => code === "switch_led") && sent.some(({ code }) => code === "colour_data_v2"), JSON.stringify(sent));
    await app.say("luz", script("Branco quente", set({ light: "Luz do quarto", on: true, kelvin: 2700 })));
    assert.match(result(), /"kelvin":2[67]\d\d.*"confirmed":true/);
    await app.say("luz", script("Apaga", set({ light: "Luz do quarto", on: false })));
    assert.match(result(), /"on":false.*"confirmed":true/);
  });

  test("“desfaz isso” põe a lâmpada como estava, sem perguntar", async () => {
    await app.say("desfaz", script("A meio, azul", set({ light: "luz do quarto", on: true, level: 50, color: "#0000ff" })));
    await app.say("desfaz", script("Apaga", set({ light: "Luz do quarto", on: false })));
    await app.say("desfaz", script("Desfaz isso", { tool: "astro_undo", args: { what: "home" } }));
    assert.match(result(), /"undone":\["mudar Luz do quarto"\]/);
    await app.say("desfaz", script("Como está?", { tool: "astro_home_list", args: {} }));
    assert.match(model.lastRequest(), /Luz do quarto[^}]*"on":true,"level":(49|50|51),"color":"#0000ff"/);
    assert.equal(app.approvals.length, 0);
  });

  test("uma lâmpada sem energia é explicada, em vez de fingir", async () => {
    await app.say("sem-energia", script("Acende", set({ light: "Luz desligada da tomada", on: true })));
    assert.match(result(), /interruptor da parede/);
    assert.deepEqual(house.asked(), []);
  });

  test("um aparelho novo é procurado antes de se dizer que não existe", async () => {
    house.add(["Candeeiro novo", "dj"]);
    await app.say("nova", script("Acende o candeeiro novo", set({ light: "candeeiro novo", on: true })));
    assert.match(result(), /"name":"Candeeiro novo".*"confirmed":true/);
  });

  test("sincroniza sozinho e diz o que apareceu, incluindo o que não sabe controlar", async () => {
    house.add(["Candeeiro novo", "dj"], ["Tomada da sala", "cz"], ["Fechadura", "ms"]);
    await app.say("sincronizar", script("Sincroniza os aparelhos", { tool: "astro_home_sync", args: {} }));
    assert.match(result(), /"smartlife":"linked","alexa":"linked"/);
    assert.match(result(), /"new":\["Tomada da sala[^"]*","Fechadura"\]/);
    assert.match(result(), /"cannot_control":\["Fechadura"\]/);
    // E a Alexa procura os mesmos aparelhos, sem pedir autorização: a frase é fixa.
    assert.match(result(), /"alexa_search":"searching"/);
    assert.deepEqual(house.asked().filter((one) => one["service"] === "amazon"), [{ service: "amazon", device: "ECHO1", kind: "command", text: "descobrir dispositivos" }]);
    assert.equal(app.approvals.length, 0);
  });

  test("com a conta ligada, procurar uma tomada nova nunca abre o quadro do código e do QR", async () => {
    await app.say("ligada", script("Localize uma tomada que acabei de conectar", { tool: "astro_home_sync", args: { link: "smartlife" } }));
    assert.match(result(), /"already_linked":"Smart Life"/);
    assert.doesNotMatch(result(), /"opened"/);
    assert.equal(app.approvals.length, 0);
  });

  test("numa conversa que pode estar a ser manipulada, uma tomada só com autorização", async () => {
    // Aqui não há base de dados: sem saber o que a conversa leu, pergunta.
    await app.say("tomada", script("Liga a tomada", set({ light: "tomada da sala", on: true })));
    assert.equal(app.approvals.length, 1, result());
    assert.deepEqual(house.asked(), []);
  });

  test("fala pela Alexa a pedido, mas uma ordem livre só com autorização", async () => {
    await app.say("alexa", script("Diz que o jantar está pronto", { tool: "astro_home_say", args: { text: "O jantar está pronto" } }, alexa));
    assert.deepEqual(house.asked(), [{ service: "amazon", device: "ECHO1", kind: "speak", text: "O jantar está pronto" }]);
    assert.deepEqual(app.approvals.map(({ pluginId }) => pluginId), ["astro-policy"]);
    assert.match(app.approvals[0]!.description, /toca samba/);
    const yes = await pair(gw, { answer: "allow-once" });
    app.close();
    try {
      await yes.say("alexa2", script("Põe samba", alexa));
      assert.deepEqual(house.asked().at(-1), { service: "amazon", device: "ECHO1", kind: "command", text: "toca samba" });
    } finally {
      yes.close();
    }
  });

  test("um dispositivo com acesso limitado não mexe na casa", async () => {
    const guest = await pair(gw, { limited: true, answer: "allow-once" });
    try {
      await guest.say("visita", script("Acende a luz", set({ light: "Luz do quarto", on: true })));
      assert.deepEqual(house.asked(), []);
    } finally {
      guest.close();
    }
  });

  test("desligar retira o acesso às duas contas", async () => {
    assert.equal((await house.cli(["desligar"])).code, 0);
    assert.ok(house.asked().some((one) => one["revoked"] === true));
    assert.match((await house.cli(["testar"])).text, /Smart Life: por ligar.*\nAlexa: por ligar/);
  });
});
