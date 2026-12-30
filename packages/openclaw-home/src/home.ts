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
  readonly name?: string | null;
  readonly original_name?: string | null;
}

interface Device {
  readonly id: string;
  readonly entry_type?: string | null;
  readonly disabled_by?: string | null;
  /** A integração e a identificação do aparelho nela. */
  readonly identifiers?: ReadonlyArray<readonly [string, string]>;
  readonly name: string | null;
  readonly name_by_user: string | null;
}

export type Kind = "light" | "switch" | "fan" | "cover" | "climate";

export interface Appliance {
  readonly id: string;
  readonly name: string;
  readonly kind: Kind;
  /** Falso se não tem energia ou se a ligação à conta caiu. */
  readonly available: boolean;
  /** Num estore, aberto. */
  readonly on: boolean;
  /** De 1 a 100: brilho, velocidade ou abertura. */
  readonly level?: number;
  readonly color?: string;
  readonly kelvin?: number;
  readonly mode?: string;
  readonly modes?: readonly string[];
  /** A temperatura pedida e a medida. */
  readonly temperature?: number;
  readonly measured?: number;
  readonly can: readonly string[];
}

export interface Echo {
  readonly name: string;
  readonly available: boolean;
  readonly deviceId: string;
  readonly speaker: string;
}

export interface Reading { readonly name: string; readonly value: string }

/** Uma câmera só se vê, na página do dono. Não se controla. */
export interface Camera {
  readonly id: string;
  readonly name: string;
  readonly available: boolean;
  /** O que a própria câmera diz: está gravando no cartão ou na conta dela. */
  readonly recording: boolean;
}

/** Uma rotina feita na aplicação Alexa. */
export interface AlexaRoutine { readonly id: string; readonly name: string }

/** Um aparelho de uma das contas, controlável ou não. */
export interface Known {
  /** "tuya:abc". Não muda quando se religa a conta ou se troca o nome. */
  readonly key: string;
  readonly name: string;
  readonly controllable: boolean;
  /** Uma câmera só se vê. */
  readonly camera?: true;
}

export interface House {
  readonly appliances: readonly Appliance[];
  readonly echoes: readonly Echo[];
  readonly cameras: readonly Camera[];
  readonly readings: readonly Reading[];
  readonly routines: readonly AlexaRoutine[];
  /** Aparelhos que as contas trazem e que o ASTRO não sabe controlar. */
  readonly others: readonly string[];
  readonly known: readonly Known[];
}

export interface Change {
  readonly on: boolean;
  readonly level?: number | undefined;
  readonly color?: string | undefined;
  readonly kelvin?: number | undefined;
  readonly temperature?: number | undefined;
  readonly mode?: string | undefined;
}

const COLOR_MODES = ["hs", "xy", "rgb", "rgbw", "rgbww"];
const KINDS: readonly string[] = ["light", "switch", "fan", "cover", "climate"];
/** Abrem a casa a quem está na rua. Não se controlam daqui. */
const ENTRANCES = ["garage", "gate", "door"];
/** Quanto se espera pela confirmação do aparelho, que vem da nuvem do fabricante. */
const CONFIRM_MS = 3_000;

/** O nome pedido não corresponde a nenhum aparelho. Pode ser um que ainda não se sincronizou. */
export class UnknownDevice extends Error {}

const hex = (rgb: unknown) => (Array.isArray(rgb) ? `#${rgb.map((part) => Number(part).toString(16).padStart(2, "0")).join("")}` : undefined);

const LEVEL: Partial<Record<Kind, string>> = { fan: "percentage", cover: "current_position" };

export function applianceOf({ entity_id, state, attributes: is }: State): Appliance {
  const kind = entity_id.split(".")[0] as Kind;
  const number = (name: string) => (typeof is[name] === "number" ? is[name] as number : undefined);
  const supports = (feature: number) => ((number("supported_features") ?? 0) & feature) !== 0;
  const base = { id: entity_id, name: String(is["friendly_name"] ?? entity_id), kind };
  if (kind === "climate") {
    const [temperature, measured] = [number("temperature"), number("current_temperature")];
    const modes = ((is["hvac_modes"] ?? []) as string[]).filter((mode) => mode !== "off");
    const on = !["off", "unavailable", "unknown"].includes(state);
    return {
      ...base, available: on || state === "off", on, ...(on ? { mode: state } : {}), modes,
      ...(temperature !== undefined ? { temperature } : {}), ...(measured !== undefined ? { measured } : {}),
      can: [...(modes.length > 1 ? ["mode"] : []), ...(supports(1) ? ["temperature"] : [])],
    };
  }
  if (kind !== "light") {
    const level = number(LEVEL[kind] ?? "");
    const on = kind === "cover" ? ["open", "opening"].includes(state) : state === "on";
    return {
      ...base, on,
      // Há estores que não dizem em que ponto estão, e obedecem na mesma.
      available: kind === "cover" ? state !== "unavailable" : on || state === "off",
      ...(on && level ? { level } : {}),
      can: supports(kind === "cover" ? 4 : 1) && kind !== "switch" ? ["level"] : [],
    };
  }
  const modes = (is["supported_color_modes"] ?? []) as string[];
  const can = [
    ...(modes.some((mode) => mode !== "onoff" && mode !== "unknown") ? ["level"] : []),
    ...(modes.some((mode) => COLOR_MODES.includes(mode)) ? ["color"] : []),
    ...(modes.includes("color_temp") ? ["kelvin"] : []),
  ];
  const on = state === "on";
  const color = COLOR_MODES.includes(String(is["color_mode"])) ? hex(is["rgb_color"]) : undefined;
  const brightness = number("brightness");
  return {
    ...base,
    available: on || state === "off",
    on,
    ...(on && brightness !== undefined ? { level: Math.max(1, Math.round(brightness / 2.55)) } : {}),
    ...(on && color ? { color } : {}),
    ...(on && !color && typeof is["color_temp_kelvin"] === "number" ? { kelvin: is["color_temp_kelvin"] } : {}),
    can,
  };
}

export const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();

export async function readHome(send: Send): Promise<House> {
  const [states, entities, devices] = await Promise.all([
    send<State[]>({ type: "get_states" }),
    send<Entity[]>({ type: "config/entity_registry/list" }),
    send<Device[]>({ type: "config/device_registry/list" }),
  ]);
  const stateOf = new Map(states.map((state) => [state.entity_id, state]));
  const deviceOf = new Map(devices.map((device) => [device.id, device]));
  const nameOf = (device: Device | undefined) => device?.name_by_user ?? device?.name ?? undefined;
  const found: Array<Appliance & { platform: string }> = [];
  const echoes: Echo[] = [];
  const readings: Reading[] = [];
  const cameras: Camera[] = [];
  const routines: AlexaRoutine[] = [];
  const known = new Set<string>();
  const watched = new Set<string>();
  for (const entity of entities) {
    const state = stateOf.get(entity.entity_id);
    if (!state || entity.disabled_by || entity.hidden_by || entity.entity_category) continue;
    const type = String(state.attributes["device_class"] ?? "");
    const alexa = entity.platform === "alexa_devices";
    const domain = entity.entity_id.split(".")[0]!;
    // Nas Alexas, "não incomodar" também aparece como um interruptor.
    if (KINDS.includes(domain) && !(domain === "switch" && alexa && type !== "outlet") && !(domain === "cover" && ENTRANCES.includes(type))) {
      found.push({ ...applianceOf(state), platform: entity.platform });
    } else if (domain === "camera") {
      cameras.push({
        id: entity.entity_id, name: String(state.attributes["friendly_name"] ?? entity.entity_id),
        available: state.state !== "unavailable", recording: state.state === "recording",
      });
      if (entity.device_id) watched.add(entity.device_id);
    } else if (domain === "sensor" && ["temperature", "humidity"].includes(type) && Number.isFinite(Number.parseFloat(state.state))) {
      readings.push({ name: String(state.attributes["friendly_name"] ?? entity.entity_id), value: `${state.state} ${String(state.attributes["unit_of_measurement"] ?? "")}`.trim() });
    } else if (alexa && domain === "button") {
      // O nome completo leva o da conta. Este é só o da rotina.
      const name = entity.name ?? entity.original_name;
      if (name && state.state !== "unavailable") routines.push({ id: entity.entity_id, name });
    } else if (alexa && entity.unique_id.endsWith("-speak") && entity.device_id) {
      // A Alexa tem duas vozes: "speak" fala, "announce" toca antes um sinal.
      echoes.push({
        name: nameOf(deviceOf.get(entity.device_id)) ?? "Alexa",
        available: state.state !== "unavailable", deviceId: entity.device_id, speaker: entity.entity_id,
      });
    } else continue;
    if (entity.device_id) known.add(entity.device_id);
  }
  // O mesmo aparelho pode vir do fabricante e da conta da Alexa. Fica o do fabricante, que confirma mais depressa.
  const appliances = found.filter((one) => one.platform !== "alexa_devices"
    || !found.some((other) => other.platform !== one.platform && other.kind === one.kind && plain(other.name) === plain(one.name)));
  return {
    appliances: appliances.map(({ platform: _, ...one }) => one), echoes, cameras, readings, routines,
    others: devices.filter((device) => !known.has(device.id) && !device.disabled_by && device.entry_type !== "service")
      .flatMap((device) => nameOf(device) ?? []),
    known: devices.flatMap((device) => {
      const [account, id] = device.identifiers?.find(([domain]) => domain === "tuya" || domain === "alexa_devices") ?? [];
      if (id === undefined || device.disabled_by || device.entry_type === "service") return [];
      return [{ key: `${account}:${id}`, name: nameOf(device) ?? "um aparelho sem nome", controllable: known.has(device.id), ...(watched.has(device.id) ? { camera: true as const } : {}) }];
    }),
  };
}

/** Escolhe pelo nome ou, sem nome, a única que houver. Na dúvida, falha com a lista. */
export function pick<T extends { readonly name: string; readonly id?: string }>(all: readonly T[], wanted: string | undefined, none: string): T {
  if (all.length === 0) throw new Error(none);
  const exact = wanted === undefined ? all : all.filter(({ id, name }) => id === wanted || plain(name) === plain(wanted));
  // O Home Assistant acrescenta o tipo ao nome: "Tomada da sala" pode chamar-se "Tomada da sala Tomada".
  const found = exact.length || wanted === undefined ? exact : all.filter(({ name }) => plain(name).startsWith(`${plain(wanted)} `));
  if (found.length === 0) throw new UnknownDevice(`Não há nenhum aparelho com esse nome. Há: ${all.map(({ name }) => name).join(", ")}.`);
  if (found.length !== 1) throw new Error(`Diga qual: ${all.map(({ name }) => name).join(", ")}.`);
  return found[0]!;
}

const NONE = "Não há aparelhos ligados ao ASTRO. Use astro_home_sync para os procurar ou para ligar a conta.";

export const findDevice = async (send: Send, wanted: string | undefined): Promise<Appliance> => {
  const { appliances } = await readHome(send);
  // "Acende a luz", sem mais nada, é a lâmpada, mesmo que haja uma tomada.
  const lights = appliances.filter(({ kind }) => kind === "light");
  return pick(wanted === undefined && lights.length ? lights : appliances, wanted, NONE);
};

/** Os serviços do Home Assistant que fazem esta mudança, por ordem. */
function services({ kind, on: was, modes = [] }: Appliance, { on, level, color, kelvin, temperature, mode }: Change): Array<[service: string, data?: object]> {
  if (kind === "cover") return !on ? [["close_cover"]] : level === undefined ? [["open_cover"]] : [["set_cover_position", { position: level }]];
  if (!on) return kind === "climate" ? [["set_hvac_mode", { hvac_mode: "off" }]] : [["turn_off"]];
  if (kind === "climate") {
    // Sem dizer o modo, liga no que a pessoa mais provavelmente quer: o automático ou o único.
    const start = mode ?? (was ? undefined : ["heat_cool", "auto"].find((one) => modes.includes(one)) ?? modes[0]);
    if (!was && !start) return [["turn_on"]];
    return [
      ...(start ? [["set_hvac_mode", { hvac_mode: start }] as [string, object]] : []),
      ...(temperature !== undefined ? [["set_temperature", { temperature }] as [string, object]] : []),
    ];
  }
  if (kind === "fan") return [["turn_on", level === undefined ? {} : { percentage: level }]];
  return [["turn_on", {
    ...(level !== undefined ? { brightness_pct: level } : {}),
    ...(color !== undefined ? { rgb_color: [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)) } : {}),
    ...(kelvin !== undefined ? { color_temp_kelvin: kelvin } : {}),
  }]];
}

/** Lança se o aparelho não permite esta mudança. */
export function check(device: Appliance, { on, level, color, kelvin, temperature, mode }: Change): void {
  const details = Object.entries({ level, color, kelvin, temperature, mode }).filter(([, value]) => value !== undefined);
  if (!on && details.length) throw new Error("Com on: false não se muda mais nada.");
  if (color !== undefined && kelvin !== undefined) throw new Error("Use color ou kelvin, não os dois.");
  for (const [name] of details) if (!device.can.includes(name)) throw new Error(`${device.name} não permite mudar ${name}.`);
  if (level !== undefined && !(level >= 1 && level <= 100)) throw new Error("level vai de 1 a 100.");
  if (color !== undefined && !/^#[0-9a-f]{6}$/i.test(color)) throw new Error("color tem de ser #RRGGBB.");
  if (mode !== undefined && !device.modes?.includes(mode)) throw new Error(`Os modos são: ${device.modes?.join(", ")}.`);
}

export async function setDevice(send: Send, device: Appliance, change: Change): Promise<{ device: Appliance; confirmed: boolean }> {
  if (!device.available) {
    throw new Error(`${device.name} não responde. Ou está sem energia, por exemplo no interruptor da parede, ou a ligação à conta caiu.`);
  }
  check(device, change);
  const { on, level, color, kelvin, temperature, mode } = change;
  for (const [service, data] of services(device, change)) {
    await send({ type: "call_service", domain: device.kind, service, target: { entity_id: device.id }, service_data: data ?? {} });
  }
  const matches = (now: Appliance) => now.available && now.on === on
    // Um estore demora a chegar ao sítio, e as ventoinhas arredondam a velocidade.
    && (level === undefined || device.kind !== "light" || Math.abs((now.level ?? 0) - level) <= 3)
    && (color === undefined || now.color !== undefined) && (kelvin === undefined || now.kelvin !== undefined)
    && (temperature === undefined || now.temperature === temperature) && (mode === undefined || now.mode === mode);
  for (const end = Date.now() + CONFIRM_MS; ;) {
    const state = (await send<State[]>({ type: "get_states" })).find(({ entity_id }) => entity_id === device.id);
    const now = state ? applianceOf(state) : device;
    if (matches(now)) return { device: now, confirmed: true };
    if (Date.now() >= end) return { device: now, confirmed: false };
    await new Promise((ok) => setTimeout(ok, 100));
  }
}

/** Põe um aparelho como estava quando foi lido. Devolve um reparo se ele não confirmar. */
export async function restore(send: Send, before: Appliance): Promise<string | undefined> {
  const { on, can, level, color, kelvin, temperature, mode } = before;
  const was = Object.fromEntries(Object.entries({ level, color, kelvin, temperature, mode }).filter(([name, value]) => value !== undefined && can.includes(name)));
  const { confirmed } = await setDevice(send, await findDevice(send, before.id), { on, ...(on && was) });
  return confirmed ? undefined : "mandei, mas o aparelho não confirmou";
}

export async function findEcho(send: Send, wanted: string | undefined): Promise<Echo> {
  const echo = pick((await readHome(send)).echoes, wanted, "Não há nenhuma Alexa ligada ao ASTRO. Use astro_home_sync com link: alexa, se a pessoa quiser ligá-la.");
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

export async function findRoutine(send: Send, wanted: string): Promise<AlexaRoutine> {
  const { routines } = await readHome(send);
  const found = routines.find(({ name }) => plain(name) === plain(wanted));
  if (found) return found;
  throw new Error(routines.length ? `Na aplicação Alexa não há essa rotina. Há: ${routines.map(({ name }) => name).join(", ")}.` : "Não encontrei rotinas na aplicação Alexa.");
}

export async function press(send: Send, routine: AlexaRoutine): Promise<void> {
  await send({ type: "call_service", domain: "button", service: "press", target: { entity_id: routine.id }, service_data: {} });
}
