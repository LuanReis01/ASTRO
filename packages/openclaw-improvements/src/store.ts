import type { Pool, PoolClient } from "pg";
import type { Proposal } from "./research.ts";

export type Status = "proposed" | "approved" | "rejected";
export interface Improvement extends Proposal {
  readonly number: number;
  readonly status: Status;
  readonly adjustments: string | null;
}
/** Uma pesquisa acabada que ainda não se contou à pessoa. */
export interface News {
  readonly id: string;
  readonly note: string | null;
  readonly sessionKey: string | null;
  readonly proposals: readonly Improvement[];
}

const MAX_ATTEMPTS = 3;
const ASKED_PER_DAY = 3;
/** Enquanto uma pesquisa corre, outra não começa. Se o ASTRO parar a meio, recomeça depois disto. */
const LEASE = "20 minutes";
const COLUMNS = "number, title, news, benefit, change, risk, sources, status, adjustments";

/** As próximas 10h de domingo, na hora local. */
const NEXT_WEEK = `(select sunday + case when sunday <= local then interval '7 days' else interval '0' end
  from (select local, date_trunc('week', local) + interval '6 days 10 hours' as sunday from (select $2::timestamptz at time zone $1 as local) c) s) at time zone $1`;
/** A primeira vez não espera pelo domingo. */
const NEXT_MORNING = `(select local::date + time '10:00' + case when local::time >= time '10:00' then interval '1 day' else interval '0' end
  from (select $2::timestamptz at time zone $1 as local) c) at time zone $1`;

export class Improvements {
  readonly #pool: Pool;
  readonly #zone: string;
  #prepared: Promise<void> | undefined;

  constructor(pool: Pool, zone: string) {
    this.#pool = pool;
    this.#zone = zone;
  }

  async #inside<T>(run: (db: PoolClient) => Promise<T>): Promise<T> {
    const db = await this.#pool.connect();
    try {
      await db.query("begin");
      const result = await run(db);
      await db.query("commit");
      return result;
    } catch (error) {
      await db.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      db.release();
    }
  }

  /** Marca a primeira pesquisa, se ainda não houver nenhuma. */
  prepare(now = new Date()): Promise<void> {
    return (this.#prepared ??= this.#plan(now).catch((error: unknown) => { this.#prepared = undefined; throw error; }));
  }

  async #plan(now: Date): Promise<void> {
    await this.#pool.query(`insert into memory.improvement_plan (next_at) values (${NEXT_MORNING}) on conflict do nothing`, [this.#zone, now]);
  }

  /** A última conversa da pessoa: é lá que se contam as novidades. */
  async follow(sessionKey: string): Promise<void> {
    await this.prepare();
    await this.#pool.query("update memory.improvement_plan set session_key = $1 where session_key is distinct from $1", [sessionKey]);
  }

  /** Pede uma pesquisa já. Falso se hoje já se pediram demasiadas. */
  async request(sessionKey: string, now = new Date()): Promise<boolean> {
    await this.prepare(now);
    return (await this.#pool.query(
      `update memory.improvement_plan set next_at = least(next_at, $2::timestamptz), attempts = 0, session_key = $3,
         asked = case when asked_on = ($2::timestamptz at time zone $1)::date then asked + 1 else 1 end, asked_on = ($2::timestamptz at time zone $1)::date
       where asked_on is distinct from ($2::timestamptz at time zone $1)::date or asked < $4`, [this.#zone, now, sessionKey, ASKED_PER_DAY])).rowCount === 1;
  }

  /** Fica com a pesquisa que está na hora, e devolve o número da tentativa. */
  async claim(now = new Date()): Promise<number | undefined> {
    return (await this.#pool.query<{ attempts: number }>(
      `update memory.improvement_plan set attempts = attempts + 1, next_at = $1::timestamptz + interval '${LEASE}'
       where next_at <= $1 returning attempts`, [now])).rows[0]?.attempts;
  }

  async titles(): Promise<string[]> {
    return (await this.#pool.query<{ title: string }>("select title from memory.improvements order by number")).rows.map((row) => row.title);
  }

  /** Guarda o resultado e marca a semana seguinte. */
  async finish(proposals: readonly Proposal[], note: string | undefined, now = new Date()): Promise<void> {
    await this.#inside(async (db) => {
      const { rows: [run] } = await db.query<{ id: string }>("insert into memory.improvement_runs (note) values ($1) returning id", [note ?? null]);
      for (const p of proposals) {
        await db.query(
          `insert into memory.improvements (number, run_id, title, news, benefit, change, risk, sources)
           select coalesce(max(number), 0) + 1, $1, $2, $3, $4, $5, $6, $7 from memory.improvements`,
          [run!.id, p.title, p.news, p.benefit, p.change, p.risk, JSON.stringify(p.sources)]);
      }
      await db.query(`update memory.improvement_plan set attempts = 0, next_at = ${NEXT_WEEK}`, [this.#zone, now]);
    });
  }

  /** Depois de uma falha: tenta mais tarde, e à terceira diz que não conseguiu. */
  async fail(attempt: number, now = new Date()): Promise<void> {
    if (attempt >= MAX_ATTEMPTS) {
      return this.finish([], `Tentei procurar novidades ${attempt} vezes e não consegui. Volto a tentar no próximo domingo, ou quando você pedir.`, now);
    }
    // A primeira falha costuma ser passageira; a segunda pode ser o limite do plano, que demora horas a repor.
    await this.#pool.query("update memory.improvement_plan set next_at = $1::timestamptz + make_interval(mins => $2)", [now, attempt === 1 ? 10 : 300]);
  }

  async untold(): Promise<News | undefined> {
    const { rows: [run] } = await this.#pool.query<{ id: string; note: string | null; sessionKey: string | null }>(
      `select r.id, r.note, p.session_key as "sessionKey" from memory.improvement_runs r cross join memory.improvement_plan p
       where r.told_at is null order by r.finished_at limit 1`);
    if (!run) return undefined;
    const { rows } = await this.#pool.query<Improvement>(`select ${COLUMNS} from memory.improvements where run_id = $1 order by number`, [run.id]);
    return { ...run, proposals: rows };
  }

  async told(id: string): Promise<void> {
    await this.#pool.query("update memory.improvement_runs set told_at = now() where id = $1", [id]);
  }

  /** As que esperam resposta e as aprovadas. As recusadas não voltam a aparecer. */
  async open(): Promise<Improvement[]> {
    return (await this.#pool.query<Improvement>(`select ${COLUMNS} from memory.improvements where status <> 'rejected' order by number`)).rows;
  }

  /** As que já se contaram e ainda não têm resposta. */
  async waiting(): Promise<number[]> {
    return (await this.#pool.query<{ number: number }>(
      `select number from memory.improvements i join memory.improvement_runs r on r.id = i.run_id
       where status = 'proposed' and told_at is not null order by number`)).rows.map((row) => row.number);
  }

  /** O título tem de ser o da proposta: é por ele que a pessoa sabe o que está a decidir. */
  async decide(number: number, title: string, status: "approved" | "rejected", adjustments?: string): Promise<Improvement | undefined> {
    return (await this.#pool.query<Improvement>(
      `update memory.improvements set status = $3, adjustments = $4, decided_at = now() where number = $1 and title = $2 returning ${COLUMNS}`,
      [number, title, status, adjustments ?? null])).rows[0];
  }
}
