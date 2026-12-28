import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface Vitals {
  readonly memory_percent: number;
  readonly top_memory: ReadonlyArray<{ readonly name: string; readonly gb: number }>;
  readonly disks: ReadonlyArray<{ readonly drive: string; readonly free_gb: number }>;
}

interface Kept { alerts: boolean; /** Quando se avisou de cada disco, até voltar a ter espaço. */ disks: Record<string, number>; memoryAt: number }

/** O Windows começa a falhar atualizações e a ficar lento abaixo disto. */
const DISK_LOW_GB = 10;
/** Só volta a avisar depois de haver folga, para não repetir por causa de uns megas. */
const DISK_FINE_GB = 15;
const DISK_AGAIN_MS = 7 * 24 * 60 * 60_000;
const MEMORY_HIGH = 92;
/** Um pico não é um problema: tem de se ver em três leituras seguidas, cerca de dez minutos. */
const MEMORY_STREAK = 3;
const MEMORY_AGAIN_MS = 6 * 60 * 60_000;
const [FROM, TO] = [8, 23];

const number = (value: number) => value.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

/** Decide quando vale a pena avisar sobre o PC. O que já avisou fica num ficheiro, para um reinício não o repetir. */
export class Health {
  readonly #file: string;
  readonly #zone: string;
  readonly #kept: Kept;
  #streak = 0;

  constructor(file: string, zone: string) {
    this.#file = file;
    this.#zone = zone;
    let saved: Partial<Kept> = {};
    try {
      saved = JSON.parse(readFileSync(file, "utf8")) as Partial<Kept>;
    } catch { /* Ainda não há, ou estragou-se: recomeça. */ }
    this.#kept = { alerts: saved.alerts ?? true, disks: saved.disks ?? {}, memoryAt: saved.memoryAt ?? 0 };
  }

  get alerts(): boolean { return this.#kept.alerts; }
  setAlerts(on: boolean): void { this.#kept.alerts = on; this.#save(); }

  /** Os avisos a dar agora, com o que o PC respondeu. */
  read(answer: unknown, now = new Date()): string[] {
    const vitals = answer as Partial<Vitals> | null | undefined;
    if (typeof vitals?.memory_percent !== "number" || !Array.isArray(vitals.disks)) { this.#streak = 0; return []; }
    this.#streak = vitals.memory_percent >= MEMORY_HIGH ? this.#streak + 1 : 0;
    const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: this.#zone }).format(now));
    const awake = hour >= FROM && hour < TO;
    const at = now.getTime();
    const before = JSON.stringify(this.#kept);
    const news: string[] = [];
    for (const { drive, free_gb: free } of vitals.disks as Vitals["disks"]) {
      if (free >= DISK_FINE_GB) delete this.#kept.disks[drive];
      if (free >= DISK_LOW_GB || !awake || at - (this.#kept.disks[drive] ?? 0) < DISK_AGAIN_MS) continue;
      this.#kept.disks[drive] = at;
      news.push(`O disco ${drive} do PC está quase cheio: restam ${number(free)} GB.`);
    }
    if (this.#streak >= MEMORY_STREAK && awake && at - this.#kept.memoryAt >= MEMORY_AGAIN_MS) {
      this.#kept.memoryAt = at;
      const most = (vitals.top_memory ?? []).slice(0, 2).map(({ name, gb }) => `${name} (${number(gb)} GB)`);
      news.push(`A memória do PC está quase cheia há uns dez minutos: ${vitals.memory_percent}%.${most.length ? ` O que mais usa: ${most.join(" e ")}.` : ""}`);
    }
    if (JSON.stringify(this.#kept) !== before) this.#save();
    return news;
  }

  #save(): void {
    mkdirSync(dirname(this.#file), { recursive: true, mode: 0o700 });
    writeFileSync(`${this.#file}.novo`, JSON.stringify(this.#kept), { mode: 0o600 });
    renameSync(`${this.#file}.novo`, this.#file);
  }
}
