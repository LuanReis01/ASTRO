import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Hub } from "./hub.ts";
import { isPrivate, makerOf } from "./makers.ts";

/** Um aparelho, como o PC o viu. */
interface Seen { readonly mac: string; readonly ip: string; readonly says?: string; readonly model?: string; readonly role?: "pc" | "router" }
interface Device {
  readonly number: number;
  ip: string;
  /** O nome que a pessoa lhe deu. */
  name?: string;
  /** O que o aparelho diz de si. Quem o fez pode ter escrito qualquer coisa. */
  says?: string;
  model?: string;
  role?: "pc" | "router";
  readonly first: number;
  last: number;
  /** Já se avisou dele, ou não é para avisar. */
  told: boolean;
}
interface Kept { alerts: boolean; since: number; lookedAt: number; next: number; devices: Record<string, Device>; /** O que o router disse da internet da última vez, se disse. */ internet?: { connected: boolean; since?: number } | undefined }

export interface Shown {
  readonly device: number;
  readonly name?: string;
  readonly says?: string;
  readonly maker?: string;
  readonly model?: string;
  readonly is?: "pc" | "router";
  readonly hidden_maker?: true;
  readonly new?: true;
  readonly last_seen?: string;
}

const DAY = 24 * 60 * 60_000;
/** No primeiro dia aprende-se quem é de casa: um telemóvel a dormir só aparece mais tarde e não é novidade. */
const LEARN_MS = DAY;
const NEW_MS = 2 * DAY;
/** Um aparelho sem nome que não volta deixa de se guardar. */
const FORGET_MS = 90 * DAY;
const MOST = 300;
const [FROM, TO] = [8, 23];

/** O nome vem de fora: fica só o que um nome precisa, e curto. */
export function clean(text: unknown, most = 40): string | undefined {
  if (typeof text !== "string") return undefined;
  return text.replace(/[^\p{L}\p{N} '’()+._-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, most).trim() || undefined;
}

function seenIn(answer: unknown): Seen[] {
  const list = (answer as { devices?: unknown } | null | undefined)?.devices;
  if (!Array.isArray(list)) return [];
  const all = new Map<string, Seen>();
  for (const one of list as Array<Record<string, unknown>>) {
    const mac = String(one?.["mac"]).toLowerCase();
    const ip = String(one?.["ip"]);
    if (!/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(mac) || !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) continue;
    const model = clean(one["model"]);
    let says = clean(one["name"]);
    // "unknown901195…": o router não sabia o nome e pôs o endereço.
    if (says?.toLowerCase().includes(mac.replaceAll(":", ""))) says = undefined;
    const role = one["role"] === "pc" || one["role"] === "router" ? one["role"] : undefined;
    all.set(mac, { mac, ip, ...(says && { says }), ...(model && { model }), ...(role && { role }) });
  }
  return [...all.values()];
}

/** Os aparelhos da rede de casa: quem são, quais responderam da última vez e quais são novos. */
export class Network {
  readonly #file: string;
  readonly #zone: string;
  readonly #kept: Kept;

  constructor(file: string, zone: string) {
    this.#file = file;
    this.#zone = zone;
    let saved: Partial<Kept> = {};
    try {
      saved = JSON.parse(readFileSync(file, "utf8")) as Partial<Kept>;
    } catch { /* Ainda não há, ou estragou-se: recomeça. */ }
    this.#kept = { alerts: saved.alerts ?? true, since: saved.since ?? 0, lookedAt: saved.lookedAt ?? 0, next: saved.next ?? 1, devices: saved.devices ?? {}, internet: saved.internet };
  }

  get alerts(): boolean { return this.#kept.alerts; }
  get lookedAt(): Date | undefined { return this.#kept.lookedAt ? new Date(this.#kept.lookedAt) : undefined; }
  setAlerts(on: boolean): void {
    this.#kept.alerts = on;
    // O que apareceu enquanto estava calado não se conta depois.
    for (const device of Object.values(this.#kept.devices)) device.told = true;
    this.#save();
  }

  /** Junta o que o PC viu agora. Falso, se a resposta não trouxer ninguém. */
  learn(answer: unknown, now = Date.now()): boolean {
    const seen = seenIn(answer);
    if (!seen.length) return false;
    const { devices } = this.#kept;
    this.#kept.since ||= now;
    const learning = now - this.#kept.since < LEARN_MS;
    for (const { mac, ip, says, model, role } of seen) {
      const device = devices[mac] ??= { number: this.#kept.next++, ip, first: now, last: now, told: learning || !this.#kept.alerts || role !== undefined };
      Object.assign(device, { ip, last: now }, says && { says }, model && { model });
      if (role) device.role = role; else delete device.role;
    }
    this.#kept.lookedAt = now;
    const router = (answer as { router?: { internet?: unknown; up_seconds?: unknown } }).router;
    this.#kept.internet = typeof router?.internet === "boolean"
      ? { connected: router.internet, ...(router.internet && typeof router.up_seconds === "number" && { since: now - router.up_seconds * 1000 }) } : undefined;
    const old = Object.entries(devices).filter(([, { name, last }]) => !name && last !== now).sort(([, a], [, b]) => a.last - b.last);
    let extra = Object.keys(devices).length - MOST;
    for (const [mac, { last }] of old) if (now - last > FORGET_MS || extra-- > 0) delete devices[mac];
    this.#save();
    return true;
  }

  /** O aviso a dar agora, um só para todos os que apareceram. De noite, espera pela manhã. */
  news(now = Date.now()): string | undefined {
    const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: this.#zone }).format(now));
    if (!this.#kept.alerts || hour < FROM || hour >= TO) return undefined;
    const fresh = Object.entries(this.#kept.devices).filter(([, { told }]) => !told);
    if (!fresh.length) return undefined;
    for (const [, device] of fresh) device.told = true;
    this.#save();
    const names = fresh.slice(0, 3).map(([mac, device]) => this.#describe(mac, device));
    if (fresh.length === 1) return `Apareceu um aparelho novo na rede de casa: ${names[0]}. Se não o reconhece, mude a senha do Wi-Fi.`;
    const rest = fresh.length - names.length;
    return `Apareceram ${fresh.length} aparelhos novos na rede de casa: ${names.join("; ")}${rest ? `; e mais ${rest}` : ""}. Se não os reconhece, mude a senha do Wi-Fi.`;
  }

  #describe(mac: string, { number, name, says, model }: Device): string {
    if (name) return name;
    const maker = makerOf(mac);
    const about = [says && `diz chamar-se ${says}`, model && `modelo ${model}`, maker && `fabricado por ${maker}`].filter(Boolean).join(", ");
    return `o número ${number}, ${about || "que não diz o que é, como costuma acontecer com os celulares"}`;
  }

  /** Quem respondeu da última vez, e quem se conhece mas não respondeu. */
  list(now = Date.now()): { online: Shown[]; away: Shown[]; /** Traz texto escrito pelos próprios aparelhos. */ outside: boolean } {
    const online: Shown[] = [];
    const away: Shown[] = [];
    let outside = false;
    const order = Object.entries(this.#kept.devices).sort(([, a], [, b]) => b.last - a.last || a.number - b.number);
    for (const [mac, { number, name, says, model, role, first, last }] of order) {
      const here = last === this.#kept.lookedAt;
      if (!here && away.length >= 20) continue;
      if (says || model) outside = true;
      const maker = makerOf(mac);
      (here ? online : away).push({
        device: number, ...(name && { name }), ...(says && { says }), ...(maker && { maker }), ...(model && { model }), ...(role && { is: role }),
        ...(isPrivate(mac) && { hidden_maker: true as const }), ...(first > this.#kept.since + LEARN_MS && now - first < NEW_MS && { new: true as const }),
        ...(!here && { last_seen: this.#when(last) }),
      });
    }
    return { online, away, outside };
  }

  /** O que o router diz da internet, sem palavra-passe. Alguns não dizem. */
  get internet(): { connected: boolean; since?: string } | undefined {
    const { connected, since } = this.#kept.internet ?? {};
    return connected === undefined ? undefined : { connected, ...(since !== undefined && { since: this.#when(since) }) };
  }

  /** Dá um nome a um aparelho e devolve o que tinha. */
  rename(number: number, name: string | undefined): string | undefined {
    const device = Object.values(this.#kept.devices).find((one) => one.number === number);
    if (!device) throw new Error("Não há nenhum aparelho com esse número. Veja a lista antes.");
    const before = device.name;
    if (name) device.name = name; else delete device.name;
    device.told = true;
    this.#save();
    return before;
  }

  #when(at: number): string {
    return new Date(at).toLocaleString("pt-BR", { timeZone: this.#zone, dateStyle: "short", timeStyle: "short" });
  }

  #save(): void {
    mkdirSync(dirname(this.#file), { recursive: true, mode: 0o700 });
    writeFileSync(`${this.#file}.novo`, JSON.stringify(this.#kept), { mode: 0o600 });
    renameSync(`${this.#file}.novo`, this.#file);
  }
}

/** O PC demora uns segundos a perguntar a todos. Fá-lo à parte, para entretanto poder receber outras ordens. */
const TRIES = 20;
/** No processo, e não no módulo, porque o plugin pode estar carregado mais do que uma vez. */
const LOOKING = Symbol.for("astro.pc.looking");
const looking = ((globalThis as { [LOOKING]?: WeakMap<Pick<Hub, "call">, Promise<unknown>> })[LOOKING] ??= new WeakMap());

/** Manda o PC olhar para a rede e espera pelo que viu. Quem pedir a meio recebe a mesma resposta. */
export function look(hub: Pick<Hub, "call">, everyMs = 1500): Promise<unknown> {
  const now = looking.get(hub);
  if (now) return now;
  const run = (async () => {
    await hub.call("network", { start: true }, 20_000);
    for (let i = 0; i < TRIES; i++) {
      await new Promise((ok) => setTimeout(ok, everyMs));
      const answer = await hub.call("network", {}, 20_000) as { ready?: boolean } | undefined;
      if (answer?.ready !== false) return answer;
    }
    throw new Error("O PC demorou demais a ver a rede.");
  })().finally(() => looking.delete(hub));
  looking.set(hub, run);
  return run;
}
