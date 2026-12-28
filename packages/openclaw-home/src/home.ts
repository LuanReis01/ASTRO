import type { Send } from "./connection.ts";

interface State {
  readonly entity_id: string;
  readonly state: string;
  readonly attributes: Readonly<Record<string, unknown>>;
}

interface Entity {
  readonly entity_id: string;
  readonly device_id: string | null;
  readonly platform: string;
  readonly unique_id: string;
  readonly entity_category: string | null;
  readonly disabled_by: string | null;
  readonly hidden_by: string | null;
}

interface Device {
  readonly id: string;
  readonly name: string | null;
  readonly name_by_user: string | null;
}

export interface Light {
  readonly id: string;
  readonly name: string;
  /** Falso se não tem energia ou se a ligação à conta caiu. */
  readonly available: boolean;
  readonly on: boolean;
  /** De 1 a 100, só com a lâmpada acesa. */
  readonly brightness?: number;
  readonly color?: string;
  readonly kelvin?: number;
  readonly can: readonly string[];
}

export interface Echo {
  readonly name: string;
  readonly available: boolean;
  readonly deviceId: string;
  readonly speaker: string;
}

export interface Change {
  readonly on: boolean;
  readonly brightness?: number | undefined;
  readonly color?: string | undefined;
  readonly kelvin?: number | undefined;
}

const COLOR_MODES = ["hs", "xy", "rgb", "rgbw", "rgbww"];
/** Quanto se espera pela confirmação da lâmpada, que vem da nuvem do fabricante. */
const CONFIRM_MS = 4_000;

const hex = (rgb: unknown) => (Array.isArray(rgb) ? `#${rgb.map((part) => Number(part).toString(16).padStart(2, "0")).join("")}` : undefined);

export function lightOf({ entity_id, state, attributes: is }: State): Light {
  const modes = (is["supported_color_modes"] ?? []) as string[];
  const can = [
    ...(modes.some((mode) => mode !== "onoff" && mode !== "unknown") ? ["brightness"] : []),
    ...(modes.some((mode) => COLOR_MODES.includes(mode)) ? ["color"] : []),
    ...(modes.includes("color_temp") ? ["kelvin"] : []),
  ];
  const on = state === "on";
  const color = COLOR_MODES.includes(String(is["color_mode"])) ? hex(is["rgb_color"]) : undefined;
  return {
    id: entity_id,
    name: String(is["friendly_name"] ?? entity_id),
    available: on || state === "off",
    on,
    ...(on && typeof is["brightness"] === "number" ? { brightness: Math.max(1, Math.round(is["brightness"] / 2.55)) } : {}),
    ...(on && color ? { color } : {}),
    ...(on && !color && typeof is["color_temp_kelvin"] === "number" ? { kelvin: is["color_temp_kelvin"] } : {}),
    can,
  };
}

export async function readHome(send: Send): Promise<{ lights: Light[]; echoes: Echo[] }> {
  const [states, entities, devices] = await Promise.all([
    send<State[]>({ type: "get_states" }),
    send<Entity[]>({ type: "config/entity_registry/list" }),
    send<Device[]>({ type: "config/device_registry/list" }),
  ]);
  const stateOf = new Map(states.map((state) => [state.entity_id, state]));
  const lights: Light[] = [];
  const echoes: Echo[] = [];
  for (const entity of entities) {
    const state = stateOf.get(entity.entity_id);
    if (!state || entity.disabled_by || entity.hidden_by || entity.entity_category) continue;
    if (entity.entity_id.startsWith("light.")) lights.push(lightOf(state));
    // A Alexa tem duas vozes: "speak" fala, "announce" toca antes um sinal.
    if (entity.platform === "alexa_devices" && entity.unique_id.endsWith("-speak") && entity.device_id) {
      const device = devices.find(({ id }) => id === entity.device_id);
      echoes.push({
        name: device?.name_by_user ?? device?.name ?? "Alexa",
        available: state.state !== "unavailable", deviceId: entity.device_id, speaker: entity.entity_id,
      });
    }
  }
  return { lights, echoes };
}

/** Escolhe pelo nome ou, sem nome, a única que houver. Na dúvida, falha com a lista. */
export function pick<T extends { readonly name: string; readonly id?: string }>(all: readonly T[], wanted: string | undefined, none: string): T {
  if (all.length === 0) throw new Error(none);
  const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
  const found = wanted === undefined ? all : all.filter(({ id, name }) => id === wanted || plain(name) === plain(wanted));
  if (found.length !== 1) throw new Error(`Diga qual: ${all.map(({ name }) => name).join(", ")}.`);
  return found[0]!;
}

export async function setLight(send: Send, wanted: string | undefined, change: Change): Promise<{ light: Light; confirmed: boolean }> {
  const { lights } = await readHome(send);
  const light = pick(lights, wanted, "Não há lâmpadas ligadas ao ASTRO. A pessoa liga-as na VM com: sudo astro casa luz");
  if (!light.available) {
    throw new Error(`${light.name} não responde. Ou está sem energia, por exemplo no interruptor da parede, ou a ligação ao Smart Life caiu.`);
  }
  const { on, brightness, color, kelvin } = change;
  if (!on && (brightness ?? color ?? kelvin) !== undefined) throw new Error("Para mudar o brilho ou a cor, use on: true.");
  if (color !== undefined && kelvin !== undefined) throw new Error("Use color ou kelvin, não os dois.");
  for (const [name, value] of Object.entries({ brightness, color, kelvin })) {
    if (value !== undefined && !light.can.includes(name)) throw new Error(`${light.name} não permite mudar ${name}.`);
  }
  if (brightness !== undefined && !(brightness >= 1 && brightness <= 100)) throw new Error("brightness vai de 1 a 100.");
  if (color !== undefined && !/^#[0-9a-f]{6}$/i.test(color)) throw new Error("color tem de ser #RRGGBB.");

  await send({
    type: "call_service", domain: "light", service: on ? "turn_on" : "turn_off", target: { entity_id: light.id },
    service_data: {
      ...(brightness !== undefined ? { brightness_pct: brightness } : {}),
      ...(color !== undefined ? { rgb_color: [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)) } : {}),
      ...(kelvin !== undefined ? { color_temp_kelvin: kelvin } : {}),
    },
  });
  const matches = (now: Light) => now.available && now.on === on
    && (brightness === undefined || Math.abs((now.brightness ?? 0) - brightness) <= 3)
    && (color === undefined || now.color !== undefined) && (kelvin === undefined || now.kelvin !== undefined);
  for (const end = Date.now() + CONFIRM_MS; ;) {
    const state = (await send<State[]>({ type: "get_states" })).find(({ entity_id }) => entity_id === light.id);
    const now = state ? lightOf(state) : light;
    if (matches(now)) return { light: now, confirmed: true };
    if (Date.now() >= end) return { light: now, confirmed: false };
    await new Promise((ok) => setTimeout(ok, 200));
  }
}

async function findEcho(send: Send, wanted: string | undefined): Promise<Echo> {
  const echo = pick((await readHome(send)).echoes, wanted, "Não há nenhuma Alexa ligada ao ASTRO. A pessoa liga-a na VM com: sudo astro casa alexa");
  if (!echo.available) throw new Error(`${echo.name} não está na Internet.`);
  return echo;
}

export async function say(send: Send, wanted: string | undefined, text: string): Promise<string> {
  const echo = await findEcho(send, wanted);
  // A Alexa aceita marcas na fala, por exemplo para tocar um ficheiro. Aqui só entra texto.
  const message = text.replace(/&/g, " e ").replace(/[<>]/g, " ").replace(/\s+/g, " ").trim();
  if (!message) throw new Error("Falta o que dizer.");
  await send({ type: "call_service", domain: "notify", service: "send_message", target: { entity_id: echo.speaker }, service_data: { message } });
  return echo.name;
}

export async function command(send: Send, wanted: string | undefined, text: string): Promise<string> {
  const echo = await findEcho(send, wanted);
  await send({ type: "call_service", domain: "alexa_devices", service: "send_text_command", service_data: { device_id: echo.deviceId, text_command: text } });
  return echo.name;
}
