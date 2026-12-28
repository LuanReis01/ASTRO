import type { Pool } from "pg";
import type { Place, Warning } from "./weather.ts";

export interface HomePlace extends Place {
  readonly alerts: boolean;
  readonly told: Readonly<Partial<Record<Warning, string>>>;
}

/** A cidade da pessoa. */
export class HomeStore {
  readonly #pool: Pool;
  constructor(pool: Pool) { this.#pool = pool; }

  async get(): Promise<HomePlace | undefined> {
    return (await this.#pool.query<HomePlace>("select name, latitude, longitude, zone, alerts, told from memory.weather_home")).rows[0];
  }

  async set({ name, latitude, longitude, zone }: Place): Promise<void> {
    await this.#pool.query(
      `insert into memory.weather_home (name, latitude, longitude, zone) values ($1, $2, $3, $4)
       on conflict (only_one) do update set name = $1, latitude = $2, longitude = $3, zone = $4, told = '{}'`, [name, latitude, longitude, zone]);
  }

  /** Falso se ainda não há cidade. */
  async setAlerts(on: boolean): Promise<boolean> {
    return (await this.#pool.query("update memory.weather_home set alerts = $1", [on])).rowCount === 1;
  }

  async told(kind: Warning, now = new Date()): Promise<void> {
    await this.#pool.query("update memory.weather_home set told = told || jsonb_build_object($1::text, $2::text)", [kind, now.toISOString()]);
  }
}
