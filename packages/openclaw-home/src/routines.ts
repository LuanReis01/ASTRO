import type { Pool } from "pg";
import { plain } from "./home.ts";
import type { Step } from "./steps.ts";

export interface Routine {
  readonly name: string;
  readonly steps: readonly Step[];
  /** "HH:MM", ou nada se só corre a pedido. */
  readonly time: string | null;
  /** 1 é segunda-feira. */
  readonly days: readonly number[];
  readonly nextAt: Date | null;
  readonly lastAt: Date | null;
  readonly lastFailures: readonly string[];
}

const MAX = 50;
/** Uma rotina que passou da hora, com o ASTRO parado, já não faz sentido: ninguém quer a casa a acordar a meio da manhã. */
const LATE_MS = 5 * 60_000;

/** O nome tal como se diz, sem pontuação. */
export const keyOf = (name: string) => plain(name.replace(/[.,!?]/g, " ").replace(/\s+/g, " "));

const FIELDS = `name, steps, to_char(at, 'HH24:MI') as time, days, next_at as "nextAt", last_at as "lastAt", last_failures as "lastFailures"`;
/** A próxima vez, em hora local: "às 7h" continua a ser às 7h quando a hora muda. */
const next = (at: string, days: string, zone: string, after: string) => `(
  select min((day::date + ${at}) at time zone ${zone})
  from generate_series((${after} at time zone ${zone})::date::timestamp, (${after} at time zone ${zone})::date + interval '8 days', interval '1 day') day
  where extract(isodow from day) = any(${days}) and (day::date + ${at}) at time zone ${zone} > ${after})`;

export class Routines {
  readonly #pool: Pool;
  readonly #zone: string;
  constructor(pool: Pool, zone: string) { this.#pool = pool; this.#zone = zone; }

  async list(): Promise<Routine[]> {
    return (await this.#pool.query<Routine>(`select ${FIELDS} from memory.home_routines order by name`)).rows;
  }

  async get(name: string): Promise<Routine | undefined> {
    return (await this.#pool.query<Routine>(`select ${FIELDS} from memory.home_routines where key = $1`, [keyOf(name)])).rows[0];
  }

  /** Cria, ou substitui a que tiver o mesmo nome. */
  async save({ name, steps, time, days }: { name: string; steps: readonly Step[]; time?: string | undefined; days?: readonly number[] | undefined }, now = new Date()): Promise<Routine> {
    const key = keyOf(name);
    if (!key || name.trim().length > 60) throw new Error("O nome da rotina tem de 1 a 60 caracteres.");
    if (time !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error("time tem de ser HH:MM.");
    if (time === undefined && days?.length) throw new Error("Falta a hora.");
    const { rows: [saved] } = await this.#pool.query<Routine>(
      `insert into memory.home_routines (key, name, steps, at, days, zone, next_at)
       select $1, $2, $3::jsonb, $4::time, $5::smallint[], $6::text,
         case when $4::time is not null then ${next("$4::time", "$5::smallint[]", "$6::text", "$7::timestamptz")} end
       where exists (select from memory.home_routines where key = $1) or (select count(*) from memory.home_routines) < ${MAX}
       on conflict (key) do update set name = excluded.name, steps = excluded.steps, at = excluded.at, days = excluded.days,
         zone = excluded.zone, next_at = excluded.next_at
       returning ${FIELDS}`,
      [key, name.trim(), JSON.stringify(steps), time ?? null, time === undefined ? [] : days?.length ? [...new Set(days)] : [1, 2, 3, 4, 5, 6, 7], this.#zone, now]);
    if (!saved) throw new Error(`Já há ${MAX} rotinas. Apague uma antes de criar outra.`);
    return saved;
  }

  async remove(name: string): Promise<boolean> {
    return (await this.#pool.query("delete from memory.home_routines where key = $1", [keyOf(name)])).rowCount === 1;
  }

  /** As que chegaram à hora. Ficam logo marcadas para a próxima vez: uma falha a meio não as repete. */
  async due(now = new Date()): Promise<Array<Routine & { late: boolean }>> {
    const { rows } = await this.#pool.query<Routine & { dueAt: Date }>(
      `with due as (select key, next_at as due_at from memory.home_routines where next_at <= $1 for update)
       update memory.home_routines r set next_at = ${next("r.at", "r.days", "r.zone", "$1::timestamptz")}
       from due where r.key = due.key returning ${FIELDS}, due_at as "dueAt"`, [now]);
    return rows.map(({ dueAt, ...routine }) => ({ ...routine, late: now.getTime() - dueAt.getTime() > LATE_MS }));
  }

  async ran(name: string, failures: readonly string[], now = new Date()): Promise<void> {
    await this.#pool.query("update memory.home_routines set last_at = $2, last_failures = $3 where key = $1", [keyOf(name), now, [...failures]]);
  }
}
