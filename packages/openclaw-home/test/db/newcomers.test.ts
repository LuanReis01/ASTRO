import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { createTestDatabase, type TestDatabase } from "../../../memory/test/db/database.ts";
import type { Send } from "../../src/connection.ts";
import { Newcomers, newsOf } from "../../src/newcomers.ts";

const MINUTE = 60_000;
interface Fake { id: string; name: string; account?: string; domain?: string; state?: string }

describe("aparelhos novos", () => {
  let db: TestDatabase;
  let present: Fake[];
  let sent: unknown[];
  let resynced: number;
  let allowed: boolean;
  const lamp = { id: "a", name: "Luz" };
  const plug = { id: "b", name: "Tomada", domain: "switch" };
  const echo = { id: "e", name: "Echo", account: "alexa_devices", domain: "notify" };
  const entityOf = ({ id, domain = "light" }: Fake) => `${domain}.${id}`;
  const send = (async (command: Record<string, unknown>) => {
    if (command["type"] === "get_states") return present.filter(({ domain }) => domain !== "none").map((one) => ({ entity_id: entityOf(one), state: one.state ?? "off", attributes: { friendly_name: one.name } }));
    if (command["type"] === "config/entity_registry/list") return present.map((one) => ({ entity_id: entityOf(one), device_id: one.id, platform: one.account ?? "tuya", unique_id: `${one.id}-speak`, entity_category: null }));
    if (command["type"] === "config/device_registry/list") return present.map(({ id, name, account = "tuya" }) => ({ id, name, name_by_user: null, identifiers: [[account, id]] }));
    sent.push((command["service_data"] as { text_command: string }).text_command);
    return undefined;
  }) as Send;
  const start = () => new Newcomers(db.pool, (run) => run(send), async () => { resynced++; }, () => allowed);

  before(async () => { db = await createTestDatabase(); });
  beforeEach(async () => { await db.pool.query("truncate memory.home_devices"); [present, sent, resynced, allowed] = [[lamp, echo], [], 0, true]; });
  after(() => db?.drop());

  test("o que já havia não é novidade, e um aparelho novo conta-se uma vez, passado um minuto", async () => {
    const newcomers = start();
    assert.equal(await newcomers.watch(0), undefined);
    present.push({ ...plug, name: "Smart Plug" });
    assert.equal(await newcomers.watch(MINUTE), undefined);
    assert.deepEqual([resynced, sent], [0, []]);
    // Entretanto a pessoa deu-lhe um nome.
    present = [lamp, echo, plug];
    const found = await newcomers.watch(2 * MINUTE);
    assert.deepEqual(found, { devices: [{ key: "tuya:b", name: "Tomada", controllable: true }], alexa: "searching" });
    assert.deepEqual([resynced, sent], [1, ["descobrir dispositivos"]]);
    assert.equal(await newcomers.watch(9 * MINUTE), undefined);
    assert.equal(await start().watch(9 * MINUTE), undefined, "nem depois de reiniciar");
    assert.equal(newsOf(found!), "Encontrei Tomada e já dá para usar comigo. Pedi à Alexa para procurar também.");
  });

  test("ligado com o ASTRO parado, é encontrado quando ele volta", async () => {
    await start().watch(0);
    present.push(plug);
    const later = start();
    await later.watch(0);
    assert.equal((await later.watch(MINUTE))?.devices[0]?.name, "Tomada");
  });

  test("retirado e ligado outra vez, volta a ser novo", async () => {
    const newcomers = start();
    present.push(plug);
    await newcomers.watch(0);
    present = [lamp, echo];
    await newcomers.watch(1);
    present.push(plug);
    await newcomers.watch(2);
    assert.equal((await newcomers.watch(2 + MINUTE))?.devices.length, 1);
  });

  test("ligar a Alexa depois não anuncia o que ela já tinha, e uma Alexa nova não se procura a si própria", async () => {
    const newcomers = start();
    present = [lamp];
    await newcomers.watch(0);
    present.push(echo);
    await newcomers.watch(1);
    assert.equal(await newcomers.watch(2 * MINUTE), undefined);
    present.push({ ...echo, id: "e2", name: "Echo da sala" });
    await newcomers.watch(3 * MINUTE);
    const found = await newcomers.watch(4 * MINUTE);
    assert.equal(newsOf(found!), "Encontrei Echo da sala e já dá para usar comigo.");
    assert.deepEqual(sent, []);
  });

  test("uma câmera nova diz-se onde se vê, e não que se controla", () => {
    assert.equal(newsOf({ devices: [{ key: "tuya:x", name: "Câmera da entrada", controllable: true, camera: true }] } as never), "Encontrei Câmera da entrada. A imagem se vê na página, em Dispositivos.");
  });

  test("a pedido, conta logo os novos e a Alexa procura mesmo sem haver nenhum", async () => {
    const newcomers = start();
    await newcomers.watch(0);
    present.push({ id: "c", name: "Fechadura", domain: "none" });
    const found = await newcomers.welcome(true);
    assert.match(newsOf(found!), /Encontrei Fechadura, mas ainda não sei controlar/);
    assert.deepEqual(await newcomers.welcome(true), { devices: [], alexa: "searching" });
    assert.equal(sent.length, 2);
  });

  test("um aparelho conhecido que volta conta como o que a pessoa acabou de ligar, e só se avisa se ela o procurou", async () => {
    const newcomers = start();
    const off = { ...plug, state: "unavailable" };
    present = [lamp, off];
    await newcomers.watch(0);
    // Pediu para procurar antes de a ligar à corrente.
    assert.equal((await newcomers.welcome(true, MINUTE))?.back, undefined);
    present = [lamp, plug];
    const found = await newcomers.watch(2 * MINUTE);
    assert.equal(newsOf(found!), "Tomada voltou a responder e já dá para usar comigo.");
    // Pediu depois.
    assert.deepEqual((await newcomers.welcome(true, 3 * MINUTE))?.back, ["Tomada"]);
    // Ninguém perguntou: apagar e acender no interruptor da parede não dá avisos.
    present = [lamp, off];
    await newcomers.watch(40 * MINUTE);
    present = [lamp, plug];
    assert.equal(await newcomers.watch(45 * MINUTE), undefined);
    // Uns segundos sem resposta é só a conta a ser relida.
    present = [lamp, off];
    await newcomers.watch(100 * MINUTE);
    present = [lamp, plug];
    assert.equal((await newcomers.welcome(true, 100 * MINUTE + 20_000))?.back, undefined);
  });

  test("diz quando a Alexa não está ligada, não responde ou está travada", async () => {
    const newcomers = start();
    allowed = false;
    assert.equal((await newcomers.welcome(true))?.alexa, "failed");
    allowed = true;
    present = [lamp, { ...echo, state: "unavailable" }];
    assert.equal((await newcomers.welcome(true))?.alexa, "failed");
    present = [lamp];
    assert.equal((await newcomers.welcome(true))?.alexa, "missing");
    assert.deepEqual(sent, []);
  });
});
