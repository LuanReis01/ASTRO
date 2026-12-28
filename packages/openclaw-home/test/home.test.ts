import assert from "node:assert/strict";
import { test } from "node:test";
import { consumeApproval, recordApproval } from "@astro/policy";
import type { Send } from "../src/connection.ts";
import { lightOf, pick, say, setLight } from "../src/home.ts";
import { createTools } from "../src/tools.ts";

const lamp = (state = "off", attributes: object = {}) => ({
  entity_id: "light.quarto", state,
  attributes: { friendly_name: "Luz do quarto", supported_color_modes: ["color_temp", "hs"], ...attributes },
});
const entity = (entity_id: string, over: object = {}) =>
  ({ entity_id, device_id: "d1", platform: "tuya", unique_id: entity_id, entity_category: null, disabled_by: null, hidden_by: null, ...over });

/** Uma casa em memória. `obeys` diz se a lâmpada confirma. */
function house(states: Array<ReturnType<typeof lamp>>, entities = states.map(({ entity_id }) => entity(entity_id)), obeys = true) {
  const calls: Array<Record<string, unknown>> = [];
  const send = (async (command: Record<string, unknown>) => {
    if (command["type"] === "get_states") return states;
    if (command["type"] === "config/entity_registry/list") return entities;
    if (command["type"] === "config/device_registry/list") return [{ id: "d1", name: "Echo", name_by_user: "Echo da sala" }];
    calls.push(command);
    const { brightness_pct: percent } = command["service_data"] as { brightness_pct?: number };
    if (obeys && states[0]) states[0] = lamp(command["service"] === "turn_on" ? "on" : "off", percent ? { brightness: percent * 2.55 } : {});
    return undefined;
  }) as Send;
  return { calls, send };
}

test("lê o estado de uma lâmpada", () => {
  assert.deepEqual(lightOf(lamp("on", { brightness: 128, color_mode: "hs", rgb_color: [255, 0, 10] })), {
    id: "light.quarto", name: "Luz do quarto", available: true, on: true, brightness: 50, color: "#ff000a", can: ["brightness", "color", "kelvin"],
  });
  assert.equal(lightOf(lamp("on", { brightness: 1, color_mode: "color_temp", color_temp_kelvin: 2700, rgb_color: [255, 200, 100] })).kelvin, 2700);
  assert.equal(lightOf(lamp("unavailable")).available, false);
  assert.deepEqual(lightOf(lamp("on", { supported_color_modes: ["onoff"] })).can, []);
});

test("sem nome, muda a única lâmpada e confirma que mudou", async () => {
  const { calls, send } = house([lamp()]);
  const { light, confirmed } = await setLight(send, undefined, { on: true, brightness: 40 });
  assert.deepEqual([light.on, light.brightness, confirmed], [true, 40, true]);
  assert.deepEqual(calls.map(({ service, target, service_data }) => [service, target, service_data]),
    [["turn_on", { entity_id: "light.quarto" }, { brightness_pct: 40 }]]);
});

test("se a lâmpada não confirmar, não diz que mudou", async () => {
  const { send } = house([lamp()], undefined, false);
  const { light, confirmed } = await setLight(send, undefined, { on: true });
  assert.deepEqual([light.on, confirmed], [false, false]);
});

test("recusa o que a lâmpada não faz, sem enviar nada", async () => {
  const { calls, send } = house([lamp("off", { supported_color_modes: ["brightness"] })]);
  for (const bad of [{ on: true, color: "#ff0000" }, { on: true, kelvin: 2700 }, { on: false, brightness: 10 }, { on: true, brightness: 0 }]) {
    await assert.rejects(setLight(send, undefined, bad), Error, JSON.stringify(bad));
  }
  await assert.rejects(setLight(house([lamp("unavailable")]).send, undefined, { on: true }), /interruptor da parede/);
  await assert.rejects(setLight(house([]).send, undefined, { on: true }), /sudo astro casa luz/);
  assert.deepEqual(calls, []);
});

test("escolhe pelo nome sem ligar a acentos e, na dúvida, pergunta", () => {
  const all = [{ id: "light.a", name: "Sala de estar" }, { id: "light.b", name: "Lâmpada" }];
  assert.equal(pick(all, "lampada", "").id, "light.b");
  assert.equal(pick(all, "light.a", "").id, "light.a");
  for (const wanted of [undefined, "cozinha"]) assert.throws(() => pick(all, wanted, ""), /Diga qual: Sala de estar, Lâmpada/);
});

test("a Alexa só recebe texto, sem marcas de som", async () => {
  const { calls, send } = house([{ entity_id: "notify.echo_speak", state: "unknown", attributes: {} } as ReturnType<typeof lamp>],
    [entity("notify.echo_speak", { platform: "alexa_devices", unique_id: "X-speak" })]);
  assert.equal(await say(send, "echo da sala", "Olá <audio src='https://mau'/> & tchau"), "Echo da sala");
  assert.equal((calls[0]!["service_data"] as { message: string }).message, "Olá audio src='https://mau'/ e tchau");
});

test("mandar na Alexa exige a autorização desta chamada", async () => {
  const { calls, send } = house([{ entity_id: "notify.echo_speak", state: "unknown", attributes: {} } as ReturnType<typeof lamp>],
    [entity("notify.echo_speak", { platform: "alexa_devices", unique_id: "X-speak" })]);
  const alexa = createTools((run) => run(send), { runId: "r", assertCurrent: () => {} }).find(({ name }) => name === "astro_home_alexa")!;
  consumeApproval("r", "c");
  await assert.rejects(alexa.execute("c", { command: "toca música" }), /autorização/);
  assert.deepEqual(calls, []);
  recordApproval("r", "c");
  await alexa.execute("c", { command: "toca música" });
  assert.deepEqual(calls[0]!["service_data"], { device_id: "d1", text_command: "toca música" });
  await assert.rejects(alexa.execute("c", { command: "toca música" }), /autorização/);
});
