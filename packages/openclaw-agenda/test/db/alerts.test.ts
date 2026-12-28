import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import pg from "pg";
import { createTestDatabase, type TestDatabase } from "../../../memory/test/db/database.ts";
import { Alerts, readSubscription } from "../../src/alerts.ts";

const keys = { p256dh: "p", auth: "a" };
const phone = { endpoint: "https://web.push.apple.com/abc", keys };
const pc = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys };
const alert = { title: "Lembrete", text: "Chá", spoken: "Lembrete: Chá." };

test("só aceita os serviços de avisos dos navegadores", () => {
  for (const ok of [phone, pc, { ...pc, endpoint: "https://db5p.notify.windows.com/w/?token=x" }]) assert.deepEqual(readSubscription(ok), ok);
  for (const endpoint of [
    "http://web.push.apple.com/abc", "https://127.0.0.1/abc", "https://web.push.apple.com:8443/abc", "https://push.apple.com.evil.example/abc",
    "https://evilfcm.googleapis.com/abc", "https://web.push.apple.com@evil.example/", "abc",
  ]) assert.equal(readSubscription({ endpoint, keys }), undefined, endpoint);
  for (const bad of [undefined, null, {}, { endpoint: phone.endpoint }, { ...phone, keys: { p256dh: 1, auth: "a" } }]) assert.equal(readSubscription(bad), undefined);
});

describe("avisos", () => {
  let db: TestDatabase;
  before(async () => { db = await createTestDatabase(); });
  beforeEach(() => db.pool.query("truncate memory.push_devices, memory.push_key"));
  after(() => db?.drop());

  const setup = (fail?: (endpoint: string) => unknown) => {
    const sent: string[] = [];
    const warnings: string[] = [];
    const approved = new Set(["phone", "pc"]);
    const alerts = new Alerts(db.pool, {
      send: async (to, payload) => {
        const error = fail?.(to.endpoint);
        if (error) throw error;
        sent.push(`${new URL(to.endpoint).hostname} ${JSON.parse(payload).text}`);
      },
      approved: async () => approved,
      warn: (message) => { warnings.push(message); },
    });
    return { alerts, sent, warnings, approved };
  };
  const devices = async () => (await db.pool.query("select device_id from memory.push_devices order by 1")).rows.map((r) => r.device_id);

  test("a chave é sempre a mesma", async () => {
    const [a, b] = await Promise.all([setup().alerts.publicKey(), setup().alerts.publicKey()]);
    assert.equal(a, b);
    assert.equal(await setup().alerts.publicKey(), a);
  });

  test("chega a todos os dispositivos, uma vez a cada um", async () => {
    const { alerts, sent } = setup();
    await alerts.subscribe("phone", { ...phone, endpoint: "https://web.push.apple.com/antigo" });
    await alerts.subscribe("phone", phone);
    await alerts.subscribe("pc", pc);
    assert.equal(await alerts.send(alert), 2);
    assert.deepEqual(sent.sort(), ["fcm.googleapis.com Chá", "web.push.apple.com Chá"]);
    assert.equal(await alerts.send(alert, "pc"), 1);
  });

  test("sem base de dados, avisa os últimos dispositivos que conheceu", async () => {
    const { alerts } = setup();
    await alerts.subscribe("phone", phone);
    const down = new pg.Pool({ connectionString: db.url, max: 1 });
    const sent: string[] = [];
    const lonely = new Alerts(down, { send: async (to) => { sent.push(to.endpoint); }, approved: async () => new Set(["phone"]), warn: () => {} });
    await lonely.remember();
    await down.end();
    assert.equal(await lonely.send(alert), 1);
    assert.deepEqual(sent, [phone.endpoint]);
  });

  test("um dispositivo retirado na VM deixa de receber", async () => {
    const { alerts, sent, approved } = setup();
    await alerts.subscribe("phone", phone);
    approved.delete("phone");
    assert.equal(await alerts.send(alert), 0);
    assert.deepEqual([sent, await devices()], [[], []]);
  });

  test("uma inscrição que expirou é esquecida, e uma falha passageira não", async () => {
    const { alerts, sent, warnings } = setup((endpoint) => endpoint === phone.endpoint && Object.assign(new Error(), { statusCode: 410 }));
    await alerts.subscribe("phone", phone);
    await alerts.subscribe("pc", pc);
    assert.equal(await alerts.send(alert), 1);
    assert.deepEqual([sent.length, warnings, await devices()], [1, [], ["pc"]]);
    const busy = setup(() => Object.assign(new Error(), { statusCode: 503 }));
    assert.equal(await busy.alerts.send(alert), 0);
    assert.match(busy.warnings[0]!, /HTTP 503/);
    assert.deepEqual(await devices(), ["pc"]);
  });
});
