import type { Pool } from "pg";
import type { Item } from "./triage.ts";

/** Antes disto, muitos dos e-mails da manhã ainda não chegaram. Depois do meio-dia, a triagem já não é da manhã. */
const FROM = "06:30";
const UNTIL = "12:00";
const MOST_TRIES = 3;
const RETRY_MINUTES = 20;

export interface Ready { readonly day: string; readonly items: readonly Item[]; readonly sessionKey: string }

export class Desk {
  readonly #pool: Pool;
  readonly #zone: string;
  constructor(pool: Pool, zone: string) { this.#pool = pool; this.#zone = zone; }

  /** A conversa em que ele falou por último é onde se escreve. */
  async follow(sessionKey: string): Promise<void> {
    await this.#pool.query(
      `insert into memory.google_desk (session_key) values ($1)
       on conflict (only_one) do update set session_key = excluded.session_key where memory.google_desk.session_key <> excluded.session_key`, [sessionKey]);
  }

  async sessionKey(): Promise<string | undefined> {
    return (await this.#pool.query<{ session_key: string }>("select session_key from memory.google_desk")).rows[0]?.session_key;
  }

  /** Fica com a triagem de hoje, se está na hora. Conta-se antes de começar: uma falha a meio não se repete sem fim. */
  async claimTriage(now = new Date()): Promise<string | undefined> {
    const { rows } = await this.#pool.query<{ day: string }>(
      `insert into memory.mail_triage as t (day, attempts, next_at)
       select ($2::timestamptz at time zone $1)::date, 1, $2::timestamptz + make_interval(mins => $5)
       where ($2::timestamptz at time zone $1)::time >= $3::time and ($2::timestamptz at time zone $1)::time < $4::time
       on conflict (day) do update set attempts = t.attempts + 1, next_at = excluded.next_at
         where t.items is null and t.next_at <= $2::timestamptz and t.attempts < $6
       returning day::text`, [this.#zone, now, FROM, UNTIL, RETRY_MINUTES, MOST_TRIES]);
    return rows[0]?.day;
  }

  async saveTriage(day: string, items: readonly Item[]): Promise<void> {
    await this.#pool.query("update memory.mail_triage set items = $2 where day = $1", [day, JSON.stringify(items)]);
    // Só serve no próprio dia, e tem o que outras pessoas escreveram.
    await this.#pool.query("delete from memory.mail_triage where day < $1::date - 1", [day]);
  }

  async unposted(now = new Date()): Promise<Ready | undefined> {
    const { rows } = await this.#pool.query<{ day: string; items: Item[]; session_key: string }>(
      `select day::text, items, session_key from memory.mail_triage, memory.google_desk
       where day = ($2::timestamptz at time zone $1)::date and posted_at is null and jsonb_array_length(items) > 0`, [this.#zone, now]);
    return rows[0] && { day: rows[0].day, items: rows[0].items, sessionKey: rows[0].session_key };
  }

  /** Falso se já se avisou deste compromisso a esta hora. */
  async claimEvent(id: string, start: Date): Promise<boolean> {
    await this.#pool.query("delete from memory.event_briefs where starts_at < now() - interval '2 days'");
    return (await this.#pool.query("insert into memory.event_briefs (event_id, starts_at) values ($1, $2) on conflict do nothing", [id, start])).rowCount === 1;
  }

  async posted(day: string): Promise<void> { await this.#pool.query("update memory.mail_triage set posted_at = now() where day = $1", [day]); }

  async today(now = new Date()): Promise<readonly Item[] | undefined> {
    return (await this.#pool.query<{ items: Item[] | null }>(
      "select items from memory.mail_triage where day = ($2::timestamptz at time zone $1)::date", [this.#zone, now])).rows[0]?.items ?? undefined;
  }

  /** A triagem de hoje, se ainda não se falou dela. Uma resposta que recomece volta a recebê-la. */
  async unmentioned(runId: string, now = new Date()): Promise<readonly Item[] | undefined> {
    return (await this.#pool.query<{ items: Item[] }>(
      `update memory.mail_triage set mentioned_run = $3
       where day = ($2::timestamptz at time zone $1)::date and jsonb_array_length(items) > 0 and (mentioned_run is null or mentioned_run = $3)
       returning items`, [this.#zone, now, runId])).rows[0]?.items;
  }
}
