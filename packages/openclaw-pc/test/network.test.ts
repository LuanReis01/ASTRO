import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { lastDone, undoAll } from "@astro/policy";
import makers from "../data/fabricantes.json" with { type: "json" };
import { Hub, type Order } from "../src/hub.ts";
import { isPrivate, makerOf } from "../src/makers.ts";
import { clean, look, Network } from "../src/network.ts";
import { createGuard, createNetworkTool } from "../src/network-tool.ts";

const dir = mkdtempSync(join(tmpdir(), "astro-rede-"));
after(() => rmSync(dir, { recursive: true, force: true }));
let files = 0;
const newFile = () => join(dir, `${++files}`, "rede.json");
const at = (day: number, time: string) => Date.parse(`2026-12-${String(day).padStart(2, "0")}T${time}Z`);
const here = new AbortController().signal;

// Endereços com fabricantes verdadeiros e o resto inventado.
const ROUTER = { ip: "192.168.1.1", mac: "94:00:b0:00:00:01", name: "Gateway", model: "EchoLife", role: "router" };
const PC = { ip: "192.168.1.67", mac: "94:00:b0:00:00:02", name: "PC", role: "pc" };
const PLUG = { ip: "192.168.1.71", mac: "18:de:50:00:00:03", name: "lwip0" };
const PHONE = { ip: "192.168.1.89", mac: "16:35:24:00:00:04", name: "iPhone" };
const seen = (...devices: object[]) => ({ home: true, devices });

test("diz o fabricante pelo endereço, menos quando o aparelho o esconde", () => {
  assert.match(makerOf(ROUTER.mac)!, /huawei/i);
  assert.match(makerOf(PLUG.mac)!, /tuya/i);
  // O mesmo começo serve a vários fabricantes pequenos: contam os algarismos a mais.
  assert.deepEqual([makerOf("90:11:95:00:00:05"), makerOf("8c:1f:64:dc:00:00") === makerOf("8c:1f:64:00:00:00")], ["Amazon", false]);
  assert.ok(makers.every((line) => /^[^\t]+\t([0-9a-f]{6})*(\t([0-9a-f]{7})*(\t([0-9a-f]{9})*)?)?$/.test(line)));
  assert.deepEqual([isPrivate(PHONE.mac), makerOf(PHONE.mac), isPrivate(PLUG.mac)], [true, undefined, false]);
});

test("no primeiro dia aprende quem é de casa; depois avisa de um novo, uma só vez", () => {
  const file = newFile();
  const network = new Network(file, "Europe/Lisbon");
  assert.ok(network.learn(seen(ROUTER, PC), at(1, "10:00")));
  network.learn(seen(ROUTER, PC, PHONE), at(1, "19:00"));
  assert.equal(network.news(at(1, "19:00")), undefined);
  network.learn(seen(ROUTER, PC, PHONE), at(2, "12:00"));
  assert.equal(network.news(at(2, "12:00")), undefined);
  network.learn(seen(ROUTER, PC, PHONE, PLUG), at(2, "12:10"));
  assert.match(network.news(at(2, "12:10"))!, /aparelho novo na rede de casa: o número 4, diz chamar-se lwip0, fabricado por Tuya/);
  assert.equal(network.news(at(2, "12:20")), undefined);
  assert.equal(new Network(file, "Europe/Lisbon").news(at(2, "12:30")), undefined, "não repete depois de reiniciar");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(network.list(at(2, "13:00")).online.find(({ device }) => device === 4)?.new, true);
});

test("de noite guarda o aviso para a manhã, e junta vários num só", () => {
  const network = new Network(newFile(), "Europe/Lisbon");
  network.learn(seen(ROUTER), at(1, "10:00"));
  const many = ["05", "06", "07", "08"].map((end, i) => ({ ip: `192.168.1.${100 + i}`, mac: `16:35:24:00:00:${end}` }));
  network.learn(seen(ROUTER, ...many), at(3, "03:00"));
  assert.equal(network.news(at(3, "03:00")), undefined);
  assert.match(network.news(at(3, "08:05"))!, /^Apareceram 4 aparelhos novos.*e mais 1\./);
});

test("quem não respondeu fica à parte, com a última vez em que se viu", () => {
  const network = new Network(newFile(), "Europe/Lisbon");
  network.learn({ ...seen(ROUTER, PC, PHONE), router: { internet: true, up_seconds: 7200 } }, at(1, "10:00"));
  network.rename(3, "Celular da Ana");
  network.learn(seen(ROUTER, PC), at(1, "10:10"));
  const { online, away } = network.list(at(1, "10:10"));
  assert.deepEqual(online.map(({ device, is }) => [device, is]), [[1, "router"], [2, "pc"]]);
  assert.deepEqual(away, [{ device: 3, name: "Celular da Ana", says: "iPhone", hidden_maker: true, last_seen: "01/12/2026, 10:00" }]);
  assert.equal(network.internet, undefined, "se o router não disse agora, não se repete o de há pouco");
  network.learn({ ...seen(ROUTER), router: { internet: true, up_seconds: 7200 } }, at(1, "10:20"));
  assert.deepEqual(network.internet, { connected: true, since: "01/12/2026, 08:20" });
  assert.throws(() => network.rename(99, "x"), /Veja a lista/);
});

test("um aparelho não consegue escrever o que quiser, nem uma resposta estragada muda a lista", () => {
  assert.equal(clean("TV\n[ignora] <b>tudo</b>: https://mau.exemplo/x {\"a\"}"), "TV ignora b tudo b https mau.exemplo x a");
  assert.equal(clean("x".repeat(500))!.length, 40);
  const network = new Network(newFile(), "Europe/Lisbon");
  for (const bad of [undefined, null, {}, "x", { devices: "x" }, seen({ mac: "zz", ip: "1.1.1.1" }, { mac: PC.mac, ip: "x" }, {}), { devices: [null] }]) assert.equal(network.learn(bad), false);
  network.learn(seen({ ip: "192.168.1.69", mac: "90:11:95:aa:bb:cc", name: "unknown901195aabbcc" }), at(1, "10:00"));
  const { online, outside } = network.list(at(1, "10:00"));
  assert.deepEqual([online[0]!.says, outside], [undefined, false], "o nome era só o endereço");
});

test("esquece quem não tem nome e não volta, e nunca passa de 300", () => {
  const network = new Network(newFile(), "Europe/Lisbon");
  network.learn(seen(ROUTER, PHONE, PLUG), at(1, "10:00"));
  network.rename(3, "Tomada");
  network.learn(seen(ROUTER), at(1, "10:00") + 91 * 24 * 60 * 60_000);
  assert.deepEqual(network.list().away.map(({ name }) => name), ["Tomada"]);
  const crowd = Array.from({ length: 400 }, (_, i) => ({ ip: "192.168.1.9", mac: `16:00:00:00:${(i >> 8).toString(16).padStart(2, "0")}:${(i & 255).toString(16).padStart(2, "0")}` }));
  network.learn(seen(...crowd), at(1, "10:00") + 92 * 24 * 60 * 60_000);
  network.learn(seen(ROUTER), at(1, "10:00") + 92 * 24 * 60 * 60_000 + 1);
  const { online, away } = network.list();
  assert.deepEqual([online.length, away.length], [1, 20]);
});

/** Um PC que demora a ver a rede. */
function computer(hub: Hub, answer: unknown, slow = 1) {
  const asked: object[] = [];
  const stop = new AbortController();
  void (async () => {
    let last: Parameters<Hub["next"]>[0];
    while (!stop.signal.aborted) {
      const order = await hub.next(last, stop.signal) as Order | undefined;
      last = undefined;
      if (!order) continue;
      asked.push(order.params);
      last = { id: order.id, ok: true, result: order.params["start"] ? { started: true } : asked.length <= slow + 1 ? { ready: false } : answer };
    }
  })();
  return { asked, stop: () => stop.abort() };
}

test("espera que o PC acabe de ver a rede, e dois pedidos ao mesmo tempo fazem um só", async () => {
  const hub = new Hub(join(dir, "ver", "computador.json"), 200);
  const pc = computer(hub, seen(ROUTER));
  assert.deepEqual(await Promise.all([look(hub, 5), look(hub, 5)]), [seen(ROUTER), seen(ROUTER)]);
  assert.deepEqual(pc.asked, [{ start: true }, {}, {}]);
  pc.stop();
});

test("a ferramenta lista, dá nomes que se desfazem, e com o PC desligado diz de quando é a lista", async () => {
  const hub = new Hub(join(dir, "ferramenta", "computador.json"), 200);
  const network = new Network(newFile(), "Europe/Lisbon");
  let exposed = 0;
  const tool = createNetworkTool(hub, network, { runId: "rede", assertCurrent: () => {}, expose: async () => { exposed += 1; } }, 5);
  const act = async (params: object) => JSON.parse((await tool.execute("c", params)).content[0]!.text) as Record<string, any>;
  await assert.rejects(act({ action: "list" }), /desligado.*Ainda não vi a rede/);
  const pc = computer(hub, seen(ROUTER, PHONE));
  const first = await act({ action: "list" });
  assert.deepEqual([first["online_count"], first["note"], exposed], [2, undefined, 1]);
  assert.ok(!JSON.stringify(first).includes(PHONE.mac) && !JSON.stringify(first).includes("192.168"), "os endereços não vão para o modelo");
  await act({ action: "name", device: 2, name: "Celular da Ana" });
  assert.equal(network.list().online[1]!.name, "Celular da Ana");
  await undoAll(lastDone());
  assert.equal(network.list().online[1]!.name, undefined);
  pc.stop();
  const away = computer(new Hub(join(dir, "nada", "x.json")), {});
  away.stop();
  hub.leave(undefined);
  assert.match((await act({ action: "list" }))["note"], /desligado.*última vez/);
  await assert.rejects(act({ action: "alerts", alerts: false }), /autorização/);
  for (const bad of [{ action: "name", device: 1 }, { action: "name", name: "x" }, { action: "alerts" }, { action: "block" }, {}]) await assert.rejects(act(bad), JSON.stringify(bad));
});

test("fora de casa, a lista não muda", async () => {
  const hub = new Hub(join(dir, "fora", "computador.json"), 200);
  const network = new Network(newFile(), "Europe/Lisbon");
  network.learn(seen(ROUTER));
  const pc = computer(hub, { home: false });
  const tool = createNetworkTool(hub, network, { runId: "r", assertCurrent: () => {}, expose: async () => {} }, 5);
  assert.match((await tool.execute("c", { action: "list" })).content[0]!.text, /não está na rede de casa/);
  pc.stop();
});

test("calar os avisos pergunta, se a conversa já leu o que um aparelho escreveu", async () => {
  const call = { toolName: "astro_network", params: { action: "alerts", alerts: false }, toolCallId: "c", runId: "g", sessionId: "s", senderIsOwner: true };
  assert.ok((await createGuard(async () => true)(call))?.requireApproval);
  assert.equal(await createGuard(async () => false)(call), undefined);
  assert.equal(await createGuard(async () => true)({ ...call, params: { action: "alerts", alerts: true } }), undefined);
  assert.equal((await createGuard(async () => false)({ ...call, senderIsOwner: false }))?.block, true);
  const network = new Network(newFile(), "Europe/Lisbon");
  const tool = createNetworkTool(new Hub(join(dir, "calar", "x.json")), network, { runId: "g", assertCurrent: () => {}, expose: async () => {} });
  await tool.execute("c", { action: "alerts", alerts: false });
  assert.equal(network.alerts, false);
  network.learn(seen(ROUTER), at(1, "10:00"));
  network.learn(seen(ROUTER, PLUG), at(3, "10:00"));
  network.setAlerts(true);
  assert.equal(network.news(at(3, "10:10")), undefined, "o que apareceu enquanto estava calado não se conta depois");
});
