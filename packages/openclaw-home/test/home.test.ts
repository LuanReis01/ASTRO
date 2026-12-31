import assert from "node:assert/strict";
import { test } from "node:test";
import { consumeApproval, lastDone, recordApproval, undoAll } from "@astro/policy";
import type { Send } from "../src/connection.ts";
import { Linker } from "../src/link.ts";
import { LinkProblem } from "../src/accounts.ts";
import { createGuard } from "../src/guard.ts";
import { againIn, orderIn, ordersDone, routineIn, Shortcut } from "../src/shortcut.ts";
import { offerPcSteps } from "@astro/openclaw-pc/bridge";
import { mendSteps, readSteps, runSteps } from "../src/steps.ts";
import { applianceOf, findDevice, pick, readHome, restore, say, setDevice, type Change } from "../src/home.ts";
import { createTools, wantsRelink } from "../src/tools.ts";

const lamp = (state = "off", attributes: object = {}) => ({
  entity_id: "light.quarto", state,
  attributes: { friendly_name: "Luz do quarto", supported_color_modes: ["color_temp", "hs"], ...attributes },
});
const entity = (entity_id: string, over: object = {}) =>
  ({ entity_id, device_id: "d1", platform: "tuya", unique_id: entity_id, entity_category: null, disabled_by: null, hidden_by: null, ...over });

const setLight = async (send: Send, wanted: string | undefined, change: Change) => setDevice(send, await findDevice(send, wanted), change);

/** Uma casa em memória. `obeys` diz se a lâmpada confirma. */
function house(states: Array<ReturnType<typeof lamp>>, entities = states.map(({ entity_id }) => entity(entity_id)), obeys = true) {
  const calls: Array<Record<string, unknown>> = [];
  const send = (async (command: Record<string, unknown>) => {
    if (command["type"] === "get_states") return states;
    if (command["type"] === "config/entity_registry/list") return entities;
    if (command["type"] === "config/device_registry/list") return [{ id: "d1", name: "Echo", name_by_user: "Echo da sala" }];
    calls.push(command);
    const { brightness_pct: percent } = command["service_data"] as { brightness_pct?: number };
    const at = states.findIndex(({ entity_id }) => entity_id === (command["target"] as { entity_id: string } | undefined)?.entity_id);
    const now = command["service"] === "turn_on" ? "on" : "off";
    if (obeys && at >= 0) states[at] = at === 0 && states[0]!.entity_id === lamp().entity_id ? lamp(now, percent ? { brightness: percent * 2.55 } : {}) : { ...states[at]!, state: now };
    return undefined;
  }) as Send;
  return { calls, send };
}

const never = async () => { throw new Error("não devia ser chamado"); };
const sources = { sync: never, linked: never, welcome: never, open: never };
const book = { list: async () => [], save: never, remove: async () => false, run: async () => undefined };

test("uma câmera é reconhecida, diz se está gravando e não conta como aparelho que não se controla", async () => {
  const camera = (state: string) => ({ entity_id: "camera.sala", state, attributes: { friendly_name: "Câmera da sala" } });
  for (const [state, available, recording] of [["recording", true, true], ["idle", true, false], ["streaming", true, false], ["unavailable", false, false]] as const) {
    const { send } = house([camera(state) as unknown as ReturnType<typeof lamp>]);
    const read = await readHome(send);
    assert.deepEqual(read.cameras, [{ id: "camera.sala", name: "Câmera da sala", available, recording }]);
    assert.deepEqual([read.appliances, read.others], [[], []]);
  }
});

test("lê o estado de uma lâmpada", () => {
  assert.deepEqual(applianceOf(lamp("on", { brightness: 128, color_mode: "hs", rgb_color: [255, 0, 10] })), {
    id: "light.quarto", name: "Luz do quarto", kind: "light", available: true, on: true, level: 50, color: "#ff000a", can: ["level", "color", "kelvin"],
  });
  assert.equal(applianceOf(lamp("on", { brightness: 1, color_mode: "color_temp", color_temp_kelvin: 2700, rgb_color: [255, 200, 100] })).kelvin, 2700);
  assert.equal(applianceOf(lamp("unavailable")).available, false);
  assert.deepEqual(applianceOf(lamp("on", { supported_color_modes: ["onoff"] })).can, []);
});

test("sem nome, muda a única lâmpada e confirma que mudou", async () => {
  const { calls, send } = house([lamp()]);
  const { device: light, confirmed } = await setLight(send, undefined, { on: true, level: 40 });
  assert.deepEqual([light.on, light.level, confirmed], [true, 40, true]);
  assert.deepEqual(calls.map(({ service, target, service_data }) => [service, target, service_data]),
    [["turn_on", { entity_id: "light.quarto" }, { brightness_pct: 40 }]]);
});

test("se a lâmpada não confirmar, não diz que mudou", async () => {
  const { send } = house([lamp()], undefined, false);
  const { device: light, confirmed } = await setLight(send, undefined, { on: true });
  assert.deepEqual([light.on, confirmed], [false, false]);
});

test("recusa o que a lâmpada não faz, sem enviar nada", async () => {
  const { calls, send } = house([lamp("off", { supported_color_modes: ["brightness"] })]);
  for (const bad of [{ on: true, color: "#ff0000" }, { on: true, kelvin: 2700 }, { on: false, level: 10 }, { on: true, level: 0 }]) {
    await assert.rejects(setLight(send, undefined, bad), Error, JSON.stringify(bad));
  }
  await assert.rejects(setLight(house([lamp("unavailable")]).send, undefined, { on: true }), /interruptor da parede/);
  await assert.rejects(setLight(house([]).send, undefined, { on: true }), /astro_home_sync/);
  assert.deepEqual(calls, []);
});

test("escolhe pelo nome sem ligar a acentos e, na dúvida, pergunta", () => {
  const all = [{ id: "light.a", name: "Sala de estar" }, { id: "light.b", name: "Lâmpada" }];
  assert.equal(pick(all, "lampada", "").id, "light.b");
  assert.equal(pick(all, "light.a", "").id, "light.a");
  assert.throws(() => pick(all, undefined, ""), /Diga qual: Sala de estar, Lâmpada/);
  assert.throws(() => pick(all, "cozinha", ""), /nenhum aparelho com esse nome/);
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
  const alexa = createTools((run) => run(send), sources, book, { runId: "r", assertCurrent: () => {} }).find(({ name }) => name === "astro_home_alexa")!;
  consumeApproval("r", "c");
  await assert.rejects(alexa.execute("c", { command: "toca música" }), /autorização/);
  assert.deepEqual(calls, []);
  recordApproval("r", "c");
  await alexa.execute("c", { command: "toca música" });
  assert.deepEqual(calls[0]!["service_data"], { device_id: "d1", text_command: "toca música" });
  await assert.rejects(alexa.execute("c", { command: "toca música" }), /autorização/);
});

const thing = (entity_id: string, state: string, attributes: object) => ({ entity_id, state, attributes }) as ReturnType<typeof lamp>;
const plug = (state = "off", name = "Tomada") => thing("switch.tomada", state, { friendly_name: name, device_class: "outlet" });

test("mostra só o que se pode controlar, sem repetir o que também vem da Alexa nem abrir a garagem", async () => {
  const states = [
    lamp(), thing("light.copia", "on", { friendly_name: "luz do quarto", supported_color_modes: ["hs"] }), plug(),
    thing("switch.dnd", "off", { friendly_name: "Echo Não incomodar" }), thing("cover.garagem", "closed", { friendly_name: "Garagem", device_class: "garage" }),
    thing("sensor.temp", "21.5", { friendly_name: "Sala", device_class: "temperature", unit_of_measurement: "°C" }),
  ];
  const { send } = house(states, states.map(({ entity_id }) =>
    entity(entity_id, { device_id: entity_id, ...(/copia|dnd/.test(entity_id) ? { platform: "alexa_devices" } : {}) })));
  const { appliances, readings } = await readHome(send);
  assert.deepEqual(appliances.map(({ id }) => id), ["light.quarto", "switch.tomada"]);
  assert.deepEqual(readings, [{ name: "Sala", value: "21.5 °C" }]);
});

test("cada tipo de aparelho recebe o pedido certo", async () => {
  const cases: Array<[ReturnType<typeof lamp>, Change, unknown]> = [
    [plug(), { on: true }, [["turn_on", {}]]],
    [thing("fan.f", "off", { supported_features: 1 }), { on: true, level: 60 }, [["turn_on", { percentage: 60 }]]],
    [thing("cover.c", "unknown", { supported_features: 4 }), { on: true, level: 30 }, [["set_cover_position", { position: 30 }]]],
    [thing("cover.c", "open", {}), { on: false }, [["close_cover", {}]]],
    [thing("climate.a", "off", { supported_features: 1, hvac_modes: ["off", "cool", "heat"] }), { on: true, mode: "cool", temperature: 22 },
      [["set_hvac_mode", { hvac_mode: "cool" }], ["set_temperature", { temperature: 22 }]]],
    [thing("climate.a", "cool", { hvac_modes: ["off", "cool"] }), { on: false }, [["set_hvac_mode", { hvac_mode: "off" }]]],
  ];
  await Promise.all(cases.map(async ([state, change, wanted]) => {
    const { calls, send } = house([state], undefined, false);
    await setDevice(send, applianceOf(state), change);
    assert.deepEqual(calls.map(({ service, service_data }) => [service, service_data]), wanted);
  }));
  const air = thing("climate.a", "cool", { hvac_modes: ["off", "cool"], supported_features: 1 });
  await assert.rejects(setDevice(house([air]).send, applianceOf(air), { on: true, mode: "dry" }), /não permite mudar mode/);
});

test("procura um aparelho novo antes de dizer que não existe", async () => {
  const states = [plug("off", "Antiga")];
  const { calls, send } = house(states);
  let synced = 0;
  const sync = async () => {
    synced++;
    states.push(thing("switch.nova", "off", { friendly_name: "Nova", device_class: "outlet" }));
    return { accounts: { smartlife: "linked", alexa: "missing" } as const, fresh: ["Nova"] };
  };
  const set = createTools((run) => run((async (command: { type: string }) => command.type === "config/entity_registry/list"
    ? states.map(({ entity_id }) => entity(entity_id)) : send(command)) as Send), { ...sources, sync }, book, { runId: "r", assertCurrent: () => {} }).find(({ name }) => name === "astro_home_set")!;
  recordApproval("r", "n");
  await set.execute("n", { device: "nova", on: true });
  assert.deepEqual([synced, (calls[0]!["target"] as { entity_id: string }).entity_id], [1, "switch.nova"]);
  // Logo a seguir, um nome que não existe não volta a sincronizar.
  await assert.rejects(set.execute("n2", { device: "inventada", on: true }), /nenhum aparelho com esse nome/);
  assert.equal(synced, 1);
});

test("uma tomada pergunta se a conversa leu conteúdo de fora, e uma lâmpada não", async () => {
  const { calls, send } = house([plug()]);
  const run = async (exposed: boolean, state: ReturnType<typeof lamp>, toolCallId: string) =>
    createGuard(async () => exposed, async () => applianceOf(state))({ toolName: "astro_home_set", params: { on: true }, toolCallId, runId: "r", sessionId: "s" });
  assert.equal(await run(true, lamp(), "g1"), undefined);
  assert.ok((await run(true, plug(), "g2"))?.requireApproval);
  assert.equal(await run(false, plug(), "g3"), undefined);
  const set = createTools((go) => go(send), sources, book, { runId: "r", assertCurrent: () => {} }).find(({ name }) => name === "astro_home_set")!;
  await assert.rejects(set.execute("g2", { on: true }), /autorização/);
  assert.deepEqual(calls, []);
  await set.execute("g3", { on: true });
  assert.equal(calls.length, 1);
});

test("ligar uma conta avança passo a passo, e a senha nunca volta para a página", async () => {
  const seen: object[] = [];
  const accounts = {
    scan: async (code: string) => { if (code !== "certo") throw new LinkProblem("código errado"); return { flow: "f", qr: "q" }; },
    scanned: async () => undefined, cancel: async () => {}, health: async () => "linked" as const,
    login: async (login: object) => { seen.push(login); throw new Error("rebentou com segredo"); },
    read: async () => ({ appliances: [], echoes: [], cameras: [], readings: [], routines: [], others: ["Sensor"], known: [] }),
  };
  const logged: string[] = [];
  const linker = new Linker(accounts, () => ["101"], (line) => logged.push(line));
  const settle = () => new Promise((ok) => setImmediate(ok));
  assert.equal(linker.start("smartlife").step, "code");
  assert.equal(linker.answer({ userCode: "errado" })?.step, "working");
  await settle();
  assert.deepEqual(linker.view, { account: "smartlife", step: "code", problem: "código errado" });
  linker.answer({ userCode: " certo " });
  await settle();
  assert.deepEqual(linker.view, { account: "smartlife", step: "scan", qr: ["101"] });
  linker.answer({});
  await settle();
  assert.deepEqual(linker.view, { account: "smartlife", step: "done", found: ["Sensor"] });
  linker.start("alexa");
  linker.answer({ username: "a@b.c", password: " com espaço ", code: "123456" });
  await settle();
  assert.deepEqual(seen, [{ username: "a@b.c", password: " com espaço ", code: "123456" }]);
  assert.doesNotMatch(JSON.stringify(linker.view), /espaço|segredo/);
});

test("reconhece uma ordem simples, e mais nada", () => {
  for (const [text, order] of [
    ["Acende a luz", { on: true, target: "luz" }], ["ASTRO, apaga a luz do quarto, por favor.", { on: false, target: "luz do quarto" }],
    ["Desligue a lâmpada!", { on: false, target: "lampada" }], ["pode ligar o abajur", { on: true, target: "abajur" }],
    ["A luz está acesa?", undefined], ["Pode apagar a luz?", undefined], ["Não apague a luz", undefined], ["Quando eu disser, apaga a luz", undefined],
    ["Acende", undefined], ["Agora apaga a luz", { on: false, target: "luz" }], ["Acende a luz agora", { on: true, target: "luz" }],
    ["Agora pode desligar.", undefined], ["Liga de novo", undefined],
  ] as const) assert.deepEqual(orderIn(text), order, text);
  for (const [text, on] of [["Agora pode desligar.", false], ["Astro, apaga.", false], ["Liga de novo", true], ["E agora acende", true]] as const) assert.deepEqual(againIn(text), { on }, text);
  for (const text of ["Desliga a tomada", "Pode desligar?", "Não desliga", "Desliga tudo", "Pode"]) assert.equal(againIn(text), undefined, text);
});

test("“agora pode desligar” só vale para a lâmpada da mensagem anterior", async () => {
  const { calls, send } = house([lamp(), plug()]);
  const shortcut = new Shortcut((run) => run(send), () => true, async () => undefined);
  const ask = async (text: string, now?: number) => { shortcut.expect("r", now); return shortcut.reply(text, "r", now); };
  assert.equal(await ask("Agora pode desligar"), undefined);
  await ask("Acende a luz");
  assert.equal(await ask("Agora pode desligar"), "Apagada.");
  assert.equal(await ask("Liga de novo"), "Acesa.");
  // Falou-se de outra coisa pelo meio.
  await ask("Toca uma música");
  assert.equal(await ask("Pode desligar"), undefined);
  // Foi o modelo a acender.
  shortcut.touched("light.quarto");
  assert.equal(await ask("Pode desligar"), "Apagada.");
  await ask("Olá");
  const before = calls.length;
  shortcut.touched("light.quarto");
  shortcut.touched("switch.outra");
  assert.equal(await ask("Pode desligar"), undefined);
  shortcut.touched("switch.outra");
  assert.equal(await ask("Pode desligar"), undefined);
  shortcut.touched("light.quarto");
  assert.equal(await ask("Pode desligar", Date.now() + 6 * 60_000), undefined);
  assert.equal(calls.length, before);
});

test("acende sem o modelo só para o dono, com a política a deixar e sem dúvidas sobre a lâmpada", async () => {
  const { calls, send } = house([lamp(), plug()]);
  let allowed = true;
  const shortcut = new Shortcut((run) => run(send), () => allowed, async () => undefined);
  const ask = async (text: string, mine = true) => { if (mine) shortcut.expect("r"); return shortcut.reply(text, "r"); };
  assert.equal(await ask("Acende a luz", false), undefined);
  for (const text of ["Liga a tomada", "Acende a luz da cozinha", "Acende a luz às dez", "Acende a luz e a tomada", "Olá"]) assert.equal(await ask(text), undefined, text);
  allowed = false;
  assert.equal(await ask("Acende a luz"), undefined);
  assert.deepEqual(calls, []);
  allowed = true;
  assert.equal(await ask("Acende a luz"), "Acesa.");
  // Cada marca vale para um pedido.
  assert.equal(await shortcut.reply("Apaga a luz", "r"), undefined);
  const two = new Shortcut((run) => run(house([lamp(), thing("light.sala", "off", { friendly_name: "Sala", supported_color_modes: ["onoff"] })]).send), () => true, async () => undefined);
  two.expect("r");
  assert.equal(await two.reply("Apaga a luz", "r"), undefined);
});

test("diz ao modelo que ordens já foram cumpridas sem ele", () => {
  const user = (...texts: string[]) => ({ role: "user", content: texts.map((text) => ({ type: "text", text })) });
  const reply = { role: "assistant", content: "Acesa." };
  assert.deepEqual(ordersDone([
    user("Acende a luz"), reply, user("[Mon] Conversation info:\n{}\n\nApaga a luz"), { role: "user", content: "Que horas são?" },
  ]), ["Apaga a luz"]);
});

test("uma rotina corre todos os passos, por ordem, e diz o que falhou", async () => {
  const { calls, send } = house([lamp(), plug()]);
  const steps = await readSteps(send, [{ do: "device", device: "luz do quarto", on: false }, { do: "device", device: "tomada", on: true, lixo: 1 }]);
  assert.deepEqual(steps, [{ do: "device", device: "Luz do quarto", on: false }, { do: "device", device: "Tomada", on: true }]);
  assert.deepEqual(await runSteps(send, [{ do: "say", text: "olá" }, { do: "device", device: "Vendida", on: true }, ...steps]), {
    failures: ["Não há nenhuma Alexa ligada ao ASTRO. Use astro_home_sync com link: alexa, se a pessoa quiser ligá-la",
      "Não há nenhum aparelho com esse nome. Há: Luz do quarto, Tomada"],
  });
  assert.deepEqual(calls.map(({ service }) => service).sort(), ["turn_off", "turn_on"]);
  for (const bad of [[], undefined, [{ do: "device", device: "Tomada" }], [{ do: "device", device: "Tomada", on: true, level: 5 }], [{ do: "apagar" }], [{ do: "say", text: " " }]]) {
    await assert.rejects(readSteps(send, bad), JSON.stringify(bad));
  }
});

test("uma rotina junta o PC e a casa, e espera pela janela de uma aplicação que acabou de abrir", async () => {
  const { calls, send } = house([lamp()]);
  const order: string[] = [];
  offerPcSteps({
    check: async (given) => given.map((one) => ({ ...one, target: "Word" }) as never),
    run: async ({ action, target }, opened, runId) => {
      order.push(`${action} ${opened.has(target!)} ${runId}`);
      if (action === "close") throw new Error("Word não está aberto.");
    },
  });
  try {
    const steps = await readSteps(send, [{ do: "pc", action: "open", target: "word" }, { do: "device", device: "luz do quarto", on: true }, { do: "pc", action: "window", target: "word", place: "left" }, { do: "pc", action: "close", target: "word" }]);
    assert.deepEqual(steps[0], { do: "pc", action: "open", target: "Word" });
    assert.deepEqual(await runSteps(send, steps, undefined, "r"), { failures: ["Word não está aberto"] });
    assert.deepEqual(order, ["open false r", "window true r", "close true r"]);
    assert.equal(calls.length, 1);
  } finally {
    offerPcSteps(undefined);
  }
  await assert.rejects(readSteps(send, [{ do: "pc", action: "lock" }]), /não está ligado a um PC/);
});

test("acerta os passos do PC que o modelo troca, sem abrir o que não foi pedido", () => {
  const given = [{ action: "window", place: "left", target: "Word" }, { action: "sound", target: "pc", volume: 20 }];
  const left = { do: "pc", action: "window", place: "left", target: "Word" };
  const sound = { do: "pc", action: "sound", volume: 20 };
  const open = { do: "pc", action: "open", target: "Word" };
  assert.deepEqual(mendSteps(given, "Cria o modo trabalho: abre o Word à esquerda e põe o volume do PC a vinte."), [open, left, sound]);
  assert.deepEqual(mendSteps(given, "Cria o modo arrumar: põe o Word à esquerda e o volume a vinte."), [left, sound]);
  assert.deepEqual(mendSteps(given, "Abre o Chrome e põe o Word à esquerda"), [left, sound]);
  assert.deepEqual(mendSteps([open, left, sound], "abre o Word à esquerda"), [open, left, sound]);
  const others = [{ do: "device", device: "Luz", on: true }, { do: "say", text: "Olá" }, { action: "shutdown" }, { do: "pc", action: "sound", target: "Spotify", volume: 5 }, "x"];
  assert.deepEqual(mendSteps(others, "abre o Word"), others);
});

test("reconhece uma rotina pelo nome, dito de várias maneiras", async () => {
  for (const text of ["Boa noite", "ASTRO, boa noite!", "Ativa a rotina Boa noite", "Executar rotina boa noite", "rotina boa noite"]) assert.equal(routineIn(text), "boa noite", text);
  for (const text of ["Modo trabalho", "ASTRO, liga o modo trabalho", "entra no modo trabalho", "ativa o modo trabalho", "rotina modo trabalho"]) assert.equal(routineIn(text), "modo trabalho", text);
  assert.equal(routineIn("liga a luz"), "liga a luz");
  assert.equal(routineIn("Boa noite?"), undefined);
  const { send } = house([lamp()]);
  const ran: string[] = [];
  const shortcut = new Shortcut((run) => run(send), () => true, async (name, allowed) => {
    if (name !== "boa noite" || !allowed()) return undefined;
    ran.push(name);
    return { name: "Boa noite", failures: ran.length > 1 ? ["Tomada não confirmou"] : [] };
  });
  const ask = (text: string) => { shortcut.expect("r"); return shortcut.reply(text, "r"); };
  assert.equal(await ask("Boa noite"), "Rotina Boa noite feita.");
  assert.equal(await ask("Boa noite"), "Rotina Boa noite feita, menos isto: Tomada não confirmou.");
  assert.equal(await ask("Bom dia"), undefined);
  assert.equal(await shortcut.reply("Boa noite", "outro"), undefined);
  assert.deepEqual(ordersDone([{ role: "user", content: "Boa noite" }, { role: "user", content: "Bom dia" }], new Set(["boa noite"])), ["Boa noite"]);
});

test("correr uma rotina pergunta se a conversa leu conteúdo de fora", async () => {
  const call = (exposed: boolean, action: string, toolCallId: string) => createGuard(async () => exposed, never)({ toolName: "astro_home_routine", params: { action, name: "Boa noite" }, toolCallId, runId: "r", sessionId: "s" });
  assert.ok((await call(true, "run", "q1"))?.requireApproval);
  assert.equal(await call(false, "run", "q2"), undefined);
  // Guardar e apagar passam sempre pela política, que já pergunta.
  assert.equal(await call(true, "save", "q3"), undefined);
  const tool = createTools((run) => run(house([]).send), sources, { ...book, run: async (name) => ({ name, failures: [] }) }, { runId: "r", assertCurrent: () => {} }).find(({ name }) => name === "astro_home_routine")!;
  await assert.rejects(tool.execute("q3", { action: "save", name: "x", steps: [] }), /autorização/);
  await assert.rejects(tool.execute("q1", { action: "run", name: "x" }), /autorização/);
  assert.deepEqual((await tool.execute("q2", { action: "run", name: "x" })).details, { ran: "x" });
});

test("desfazer põe a lâmpada como estava, também a que se mudou sem o modelo", async () => {
  const { calls, send } = house([lamp("on", { brightness: 128, color_mode: "hs", rgb_color: [255, 0, 10] })]);
  const set = createTools((run) => run(send), sources, book, { runId: "luz", assertCurrent: () => {} }).find(({ name }) => name === "astro_home_set")!;
  await set.execute("c", { on: false });
  const shortcut = new Shortcut((run) => run(send), () => true, async () => undefined);
  shortcut.expect("atalho");
  assert.equal(await shortcut.reply("acende a luz", "atalho"), "Acesa.");
  assert.deepEqual(lastDone().map(({ what, free }) => [what, free]), [["mudar Luz do quarto", true]]);
  await undoAll(lastDone());
  assert.equal(calls.at(-1)!["service"], "turn_off");
  assert.equal(lastDone()[0]?.runId, "luz");
  await undoAll(lastDone());
  assert.deepEqual([calls.at(-1)!["service"], calls.at(-1)!["service_data"]], ["turn_on", { brightness_pct: 50, rgb_color: [255, 0, 10] }]);
});

test("um ar-condicionado volta ao modo e à temperatura, e uma cortina à abertura", async () => {
  const states = [
    { entity_id: "climate.sala", state: "cool", attributes: { friendly_name: "Ar", hvac_modes: ["off", "cool", "heat"], temperature: 21, supported_features: 1 } },
    { entity_id: "cover.sala", state: "open", attributes: { friendly_name: "Cortina", current_position: 40, supported_features: 4 } },
  ] as never;
  const { calls, send } = house(states);
  for (const name of ["Ar", "Cortina"]) await restore(send, await findDevice(send, name));
  assert.deepEqual(calls.map(({ service, service_data }) => [service, service_data]),
    [["set_hvac_mode", { hvac_mode: "cool" }], ["set_temperature", { temperature: 21 }], ["set_cover_position", { position: 40 }]]);
});

test("uma rotina diz como estava cada aparelho antes de lhe mexer", async () => {
  const { send } = house([lamp("on")]);
  const before: string[] = [];
  await runSteps(send, [{ do: "device", device: "Luz do quarto", on: false }], (one) => before.push(`${one.name} ${one.on}`));
  assert.deepEqual(before, ["Luz do quarto true"]);
});

test("com a conta a funcionar, um pedido para a ligar só procura os aparelhos, a não ser que a pessoa a queira religar", async () => {
  const opened: string[] = [];
  let synced = 0;
  let said = "agora localize uma tomada inteligente que eu acabei de conectar";
  const tool = createTools((run) => run(house([lamp()]).send), {
    linked: async () => ({ smartlife: true, alexa: false }), open: async (account) => { opened.push(account); },
    sync: async () => { synced++; return { accounts: { smartlife: "linked", alexa: "missing" }, fresh: [] }; },
    welcome: async () => ({ devices: [], alexa: "missing", back: ["Tomada"] }),
  }, book, { runId: "r", assertCurrent: () => {}, said: () => said }).find(({ name }) => name === "astro_home_sync")!;
  const ask = async (link?: string) => (await tool.execute("s", link ? { link } : {})).details as Record<string, unknown>;
  const found = await ask("smartlife");
  assert.deepEqual([found["already_linked"], found["new"], found["back_online"], opened, synced], ["Smart Life", [], ["Tomada"], [], 1]);
  assert.equal((await ask("alexa"))["opened"], "Alexa");
  said = "Liga outra vez o Smart Life";
  assert.equal((await ask("smartlife"))["opened"], "Smart Life");
  assert.deepEqual([opened, synced], [["alexa", "smartlife"], 1]);
});

test("só um pedido claro religa uma conta que funciona", () => {
  for (const text of ["Liga outra vez o Smart Life", "religa a Alexa", "Quero trocar a conta da Alexa", "conecta o smartlife de novo", "liga com outra conta"]) assert.ok(wantsRelink(text), text);
  for (const text of [undefined, "Liga o Smart Life", "liga a tomada outra vez", "sincroniza os aparelhos de novo", "Toda vez que eu adicionar uma nova tomada, não me peça a conta"]) assert.ok(!wantsRelink(text), text);
});

test("o código do Smart Life já guardado salta esse passo, e um que deixou de servir volta a pedir-se", async () => {
  const used: string[] = [];
  let good = true;
  const accounts = {
    scan: async (code: string) => { used.push(code); if (!good) throw new LinkProblem("código recusado"); return { flow: "f", qr: "q" }; },
    scanned: async () => undefined, cancel: async () => {}, health: async () => "linked" as const, login: async () => {}, read: never,
  };
  const linker = new Linker(accounts, () => ["1"], () => {}, () => "guardado");
  const settle = () => new Promise((ok) => setImmediate(ok));
  assert.equal(linker.start("smartlife").step, "working");
  await settle();
  assert.deepEqual(linker.view, { account: "smartlife", step: "scan", qr: ["1"] });
  assert.doesNotMatch(JSON.stringify(linker.view), /guardado/);
  good = false;
  linker.start("smartlife");
  await settle();
  assert.deepEqual(linker.view, { account: "smartlife", step: "code", problem: "código recusado" });
  assert.deepEqual(used, ["guardado", "guardado"]);
  assert.equal(linker.start("alexa").step, "login");
});
