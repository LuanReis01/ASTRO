import assert from "node:assert/strict";
import { request } from "node:https";
import { after, before, describe, test } from "node:test";
import { createTestDatabase, type TestDatabase } from "../../../packages/memory/test/db/database.ts";
import { script, startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { pair, type Paired } from "../paired.ts";
import { startServe, startTailscale } from "../web/serve.ts";

const OWNER = "luan@example.com";
const routine = (args: object) => ({ tool: "astro_home_routine", args: { ...args } });

/** Um PC que fala com o ASTRO como o agente do Windows. O Word demora a mostrar a janela. */
async function startPc(port: number, serve: { readonly origin: string; readonly cert: string }) {
  const post = (path: string, body: object, headers: Record<string, string> = {}) =>
    fetch(`http://127.0.0.1:${port}/astro/pc/${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  const { key } = JSON.parse(await new Promise<string>((ok, fail) => {
    const { port: outside } = new URL(serve.origin);
    const req = request({ host: "localhost", port: outside, path: "/astro/pc/registar", method: "POST", ca: serve.cert, headers: { origin: `https://localhost:${outside}` } }, (res) => {
      let text = "";
      res.on("data", (part) => { text += part; }).on("end", () => (res.statusCode === 200 ? ok(text) : fail(new Error(`registar: ${res.statusCode}`))));
    });
    req.on("error", fail).end(JSON.stringify({ name: "PC" }));
  })) as { key: string };
  const asked: string[] = [];
  let on = true;
  let looks = 0;
  const reply = (action: string, params: Record<string, unknown>) => {
    if (action === "status") return { result: { on: true, apps: ["Word", "Discord"], sites: [], folders: ["Documentos"] } };
    asked.push([action, ...["target", "place", "undo", "volume"].map((name) => params[name]).filter((one) => one !== undefined)].join(" "));
    if (action === "window" && params["place"] !== "undo" && looks++ < 1) return { error: "Word não está aberto." };
    if (action === "window") return { result: { window: "Word", place: params["place"], undo: "1" } };
    return { result: action === "sound" ? { volume: params["volume"], before: 70 } : { asked_to_open: params["target"] } };
  };
  const loop = (async () => {
    let answer: object | undefined;
    while (on) {
      const got = await post("esperar", { answer }, { authorization: `Bearer ${key}` }).catch(() => undefined);
      answer = undefined;
      if (got?.status !== 200) continue;
      const { id, action, params } = await got.json() as { id: string; action: string; params: Record<string, unknown> };
      const said = reply(action, params);
      answer = { id, ok: !("error" in said), ...said };
    }
  })();
  return { asked, stop: async () => { on = false; await post("esperar", { leaving: true }, { authorization: `Bearer ${key}` }).catch(() => undefined); await loop; } };
}

describe("rotinas no PC, com um OpenClaw real e a casa sem responder", { timeout: 120_000 }, () => {
  let db: TestDatabase;
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let serve: Awaited<ReturnType<typeof startServe>>;
  let tailscale: Awaited<ReturnType<typeof startTailscale>>;
  let gw: Gateway;
  let app: Paired;
  let pc: Awaited<ReturnType<typeof startPc>>;
  const result = () => model.lastRequest().split("\n").at(-1)!.slice(-900);

  before(async () => {
    [db, model, serve, tailscale] = await Promise.all([createTestDatabase(), startFakeModel(), startServe(), startTailscale({ "100.64.0.1": { login: OWNER }, "100.64.0.2": { login: OWNER } })]);
    gw = await startGateway({
      plugin: true, publicOrigin: serve.origin, memory: { databaseUrl: db.url, modelBaseUrl: model.baseUrl },
      env: { ASTRO_TAILSCALE_SOCKET: tailscale.socket, ASTRO_HOME_URL: "http://127.0.0.1:9", ASTRO_HOME_TOKEN: "falso" },
    });
    app = await pair(gw, { answer: "allow-once" });
    serve.to(gw.port);
    serve.from("100.64.0.2", OWNER);
    pc = await startPc(gw.port, serve);
  });
  after(async () => {
    app?.close();
    await gw?.stop();
    await pc?.stop();
    await Promise.all([model?.stop(), serve?.stop(), tailscale?.stop()]);
    await db?.drop();
  });

  test("guarda o modo trabalho com uma só autorização, sem mexer em nada", async () => {
    await app.say("pc", script("Cria o modo trabalho", routine({
      action: "save", name: "Modo trabalho",
      steps: [{ do: "pc", action: "open", target: "word" }, { do: "pc", action: "window", target: "word", place: "left" }, { do: "pc", action: "sound", volume: 20 }],
    })));
    assert.match(result(), /"saved":\{"name":"Modo trabalho","steps":\[\{.*"target":"Word"/);
    assert.equal(app.approvals.length, 1);
    assert.deepEqual(pc.asked, []);
  });

  test("com os passos como o modelo gratuito os escreveu, a pessoa autoriza já os certos", async () => {
    await app.say("troca", script("Cria o modo escrita: abre o Word à esquerda e põe o volume do PC a vinte.", routine({
      action: "save", name: "Modo escrita", steps: [{ action: "window", place: "left", target: "Word" }, { action: "sound", target: "pc", volume: 20 }],
    })));
    const { rows: [saved] } = await db.pool.query("delete from memory.home_routines where name = 'Modo escrita' returning steps");
    assert.deepEqual(saved?.steps, [{ do: "pc", action: "open", target: "Word" }, { do: "pc", action: "window", place: "left", target: "Word" }, { do: "pc", action: "sound", volume: 20 }], result());
    assert.match(app.approvals.at(-1)!.description, /Word/);
    app.approvals.pop();
  });

  test("quem pede para criar a rotina não vê o Word abrir já", async () => {
    pc.asked.length = 0;
    await app.say("cedo", script("Cria o modo leitura: abre o Word à esquerda.", { tool: "astro_pc", args: { action: "open", target: "Word" } }));
    assert.match(result(), /Use astro_home_routine com action save/);
    assert.deepEqual(pc.asked, []);
    await app.say("cedo", script("Abre o Word", { tool: "astro_pc", args: { action: "open", target: "Word" } }));
    assert.deepEqual(pc.asked, ["open Word"]);
    pc.asked.length = 0;
  });

  test("dizer o nome corre-a sem chamar o modelo, espera pela janela, e desfaz-se", async () => {
    await app.request("astro.mine", { runId: app.nextId("pc") });
    const before = model.requestCount();
    await app.say("pc", "ASTRO, liga o modo trabalho");
    assert.equal(model.requestCount(), before);
    assert.deepEqual(pc.asked, ["open Word", "window Word left", "window Word left", "sound 20"]);
    assert.deepEqual((await db.pool.query("select last_failures from memory.home_routines")).rows, [{ last_failures: [] }]);
    assert.equal(app.approvals.length, 1);

    pc.asked.length = 0;
    await app.say("pc", script("Desfaz isso", { tool: "astro_undo", args: { what: "pc" } }));
    assert.match(result(), /"undone":\["mudar o volume do PC","mexer na janela de Word"\].*"cannot_undo":\["abrir Word/);
    assert.deepEqual(pc.asked, ["sound 70", "window undo 1"]);
  });

  test("com a casa em baixo, faz-se o que é do PC e diz-se o que falhou", async () => {
    await db.pool.query("update memory.home_routines set steps = $1::jsonb || steps", [JSON.stringify([{ do: "device", device: "Luz", on: true }])]);
    pc.asked.length = 0;
    await app.request("astro.mine", { runId: app.nextId("pc") });
    await app.say("pc", "Modo trabalho");
    assert.deepEqual(pc.asked, ["open Word", "window Word left", "sound 20"]);
    assert.deepEqual((await db.pool.query("select last_failures from memory.home_routines")).rows, [{ last_failures: ["a casa não respondeu"] }]);
  });

  test("uma rotina não desliga o PC nem mexe em ficheiros", async () => {
    pc.asked.length = 0;
    await app.say("pc", script("Cria uma rotina perigosa", routine({ action: "save", name: "Fim", steps: [{ do: "pc", action: "shutdown" }] })));
    await app.say("pc", script("Cria outra", routine({ action: "save", name: "Fim", steps: [{ do: "pc", action: "open", target: "Photoshop" }] })));
    assert.match(result(), /não há .*Photoshop.*lista autorizada/);
    assert.equal((await db.pool.query("select 1 from memory.home_routines where name = 'Fim'")).rowCount, 0);
    assert.deepEqual(pc.asked, []);
  });
});
