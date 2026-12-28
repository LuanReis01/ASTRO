import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { createTestDatabase, type TestDatabase } from "../../../packages/memory/test/db/database.ts";
import { script, startFakeModel } from "../fake-model.ts";
import { startGateway, type Gateway } from "../gateway.ts";
import { pair, type Paired } from "../paired.ts";
import { startHouse } from "./house.ts";

const routine = (args: object) => ({ tool: "astro_home_routine", args: { ...args } });

describe("rotinas da casa, com o Home Assistant, o OpenClaw e o PostgreSQL reais", { timeout: 300_000 }, () => {
  let house: Awaited<ReturnType<typeof startHouse>>;
  let model: Awaited<ReturnType<typeof startFakeModel>>;
  let db: TestDatabase;
  let accounts: ReturnType<typeof house.accounts>;
  let gw: Gateway;
  let app: Paired;
  const result = () => model.lastRequest().split("\n").at(-1)!.slice(-900);
  const amazon = () => house.asked().filter((one) => one["service"] === "amazon").map(({ kind, text }) => [kind, text]);
  const lamp = () => house.asked().filter((one) => one["device"] === "lamp1").length;

  before(async () => {
    [house, model, db] = await Promise.all([startHouse(), startFakeModel(), createTestDatabase()]);
    const { out } = await house.cli(["preparar"]);
    for (const line of out.trim().split("\n")) house.env[line.split("=")[0]!] = line.slice(line.indexOf("=") + 1);
    assert.equal((await house.cli(["ligar", "luz"], "teste12\n\n\n")).code, 0);
    assert.equal((await house.cli(["ligar", "alexa"], "luan@example.com\nsenha-falsa\n123456\n")).code, 0);
    accounts = house.accounts();
    gw = await startGateway({
      plugin: true, memory: { databaseUrl: db.url, modelBaseUrl: model.baseUrl },
      env: { ASTRO_HOME_URL: house.url, ASTRO_HOME_TOKEN: house.env["ASTRO_HOME_TOKEN"]!, ASTRO_HOME_SOCKET: accounts.path },
    });
    app = await pair(gw, { answer: "allow-once" });
  }, { timeout: 200_000 });
  beforeEach(() => { app.approvals.length = 0; house.forget(); });
  after(async () => {
    app?.close();
    await gw?.stop();
    await model?.stop();
    accounts?.stop();
    await house?.stop();
    await db?.drop();
  });

  test("cria uma rotina com uma só autorização, que mostra os passos", async () => {
    await app.say("casa", script("Cria a rotina Boa noite", routine({
      action: "save", name: "Boa noite", time: "23:00", days: ["mon", "fri"],
      steps: [{ do: "device", device: "luz do quarto", on: false }, { do: "say", text: "Até amanhã" }, { do: "alexa_routine", text: "hora do café" }],
    })));
    assert.match(result(), /"saved":\{"name":"Boa noite".*"time":"23:00","days":\["mon","fri"\]/);
    assert.equal(app.approvals.length, 1);
    assert.match(app.approvals[0]!.description, /Até amanhã/);
    assert.deepEqual(house.asked(), []);
  });

  test("dizer o nome corre-a sem chamar o modelo", async () => {
    await app.request("astro.home.mine", { runId: app.nextId("casa") });
    const before = model.requestsWith("").length;
    await app.say("casa", "Boa noite");
    assert.equal(model.requestsWith("").length, before);
    assert.ok(lamp() > 0);
    assert.deepEqual(amazon(), [["speak", "Até amanhã"], ["routine", "Hora do café"]]);
    assert.equal(app.approvals.length, 0);
  });

  test("“desfaz isso” repõe a lâmpada da rotina e diz que a Alexa não volta atrás", async () => {
    await app.say("casa", script("Desfaz isso", { tool: "astro_undo", args: { what: "home" } }));
    assert.match(result(), /"undone":\["mudar Luz do quarto"\].*"cannot_undo":\["o que a rotina[^\]]*Alexa/);
    assert.ok(lamp() > 0);
    assert.deepEqual(amazon(), []);
  });

  test("uma ordem que não passa pelo modelo também conta para notar hábitos", async () => {
    await app.request("astro.home.mine", { runId: app.nextId("casa") });
    const before = model.requestsWith("").length;
    await app.say("casa", "Acende a luz do quarto");
    assert.equal(model.requestsWith("").length, before);
    assert.deepEqual((await db.pool.query("select message from memory.requests where message like 'Acende%'")).rows, [{ message: "Acende a luz do quarto" }]);
  });

  test("corre sozinha à hora marcada, uma vez, e o travão impede-a", async () => {
    const dueNow = () => db.pool.query("update memory.home_routines set next_at = now()");
    const last = async () => (await db.pool.query<{ last_at: Date; last_failures: string[] }>("select last_at, last_failures from memory.home_routines")).rows[0]!;
    const waitAfter = async (before: Date) => {
      for (let i = 0; i < 150; i++) {
        const now = await last();
        if (now.last_at > before) return now;
        await new Promise((ok) => setTimeout(ok, 100));
      }
      throw new Error("a rotina não correu");
    };
    let before = (await last()).last_at;
    await dueNow();
    assert.deepEqual((await waitAfter(before)).last_failures, []);
    assert.deepEqual(amazon(), [["speak", "Até amanhã"], ["routine", "Hora do café"]]);

    house.forget();
    before = (await last()).last_at;
    writeFileSync(join(gw.dataDir, "brake"), "");
    await dueNow();
    assert.match((await waitAfter(before)).last_failures[0]!, /travão/);
    rmSync(join(gw.dataDir, "brake"));
    assert.deepEqual(house.asked(), []);
  });

  test("corre uma rotina feita na aplicação Alexa, e lista as duas", async () => {
    await app.say("casa", script("Corre a hora do café", routine({ action: "run", name: "hora do café" })));
    assert.deepEqual(amazon(), [["routine", "Hora do café"]]);
    await app.say("casa", script("Que rotinas há?", routine({ action: "list" })));
    assert.match(result(), /"alexa_routines":\["Hora do café"\]/);
    assert.doesNotMatch(result(), /example\.com/);
  });

  test("apagar pede autorização e deixa de correr", async () => {
    await app.say("casa", script("Apaga a rotina", routine({ action: "delete", name: "Boa noite" })));
    assert.equal(app.approvals.length, 1);
    assert.match(result(), /"deleted":"Boa noite"/);
  });

  test("um aparelho acabado de emparelhar é encontrado sozinho, com o nome certo, e a Alexa vai procurá-lo", async () => {
    const known = async () => (await db.pool.query<{ key: string }>("select key from memory.home_devices order by key")).rows.map(({ key }) => key);
    assert.deepEqual(await known(), ["alexa_devices:ECHO1", "tuya:lamp1", "tuya:lamp2"]);
    house.pair(["tomada", "Smart Plug", "cz"]);
    await new Promise((ok) => setTimeout(ok, 25_000));
    assert.equal((await known()).length, 3, "ainda espera pelo nome");
    // A pessoa dá-lhe o nome no fim de o emparelhar.
    house.pair(["tomada", "Tomada do escritório", "cz"]);
    for (const end = Date.now() + 90_000; (await known()).length === 3 && Date.now() < end;) await new Promise((ok) => setTimeout(ok, 500));
    assert.ok((await known()).includes("tuya:novo-tomada"));
    await new Promise((ok) => setTimeout(ok, 2_000));
    assert.deepEqual(amazon(), [["command", "descobrir dispositivos"]]);
    await app.say("casa", script("Liga a tomada do escritório", { tool: "astro_home_set", args: { device: "Tomada do escritório", on: true } }));
    assert.match(result(), /Tomada do escritório.*"confirmed":true/);
  });
});
