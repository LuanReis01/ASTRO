import type { Pool } from "pg";

export type Kind = "reminder" | "task";
export type Repeat = "once" | "weekly" | "monthly" | "yearly";

export interface NewEntry {
  readonly kind: Kind;
  readonly content: string;
  /** Hora local, "2026-12-28T18:00". Sem data, "18:00", é a próxima vez que forem essas horas. */
  readonly at: string | { readonly inMinutes: number };
  readonly repeat: Repeat;
  /** 1 é segunda-feira. Só para `weekly`; vazio quer dizer o dia da semana de `at`. */
  readonly days?: readonly number[];
  readonly sessionKey: string;
}

export interface Entry {
  readonly id: string;
  readonly kind: Kind;
  readonly content: string;
  readonly repeat: Repeat;
  readonly days: readonly number[];
  readonly nextAt: Date | null;
  readonly sessionKey: string;
}

/** Uma entrada que chegou à hora. */
export interface Notice {
  readonly id: string;
  readonly kind: Kind;
  readonly content: string;
  readonly dueAt: Date;
  readonly attempts: number;
  /** A conversa onde foi pedida. */
  readonly sessionKey: string;
}

/** Um lembrete num certo dia. */
export interface Coming {
  readonly content: string;
  /** Hora local, "HH:MM". */
  readonly at: string;
}

export interface Told {
  readonly body: string;
  readonly dueAt: Date;
  readonly external: boolean;
}

/** Limites contra um pedido em ciclo. Cada tarefa gasta pedidos aos modelos de IA. */
const MAX_ACTIVE: Readonly<Record<Kind, number>> = { reminder: 200, task: 20 };

/**
 * A próxima vez depois de `after`, no fuso da entrada. Conta em hora local, por isso "às 8h"
 * continua a ser às 8h quando a hora muda, e o dia 31 passa ao último dia dos meses curtos.
 */
const next = (e: string, after: string) => `(
  select min(local at time zone ${e}.zone) from (
    select ${e}.starts as local where ${e}.repeat = 'once'
    union all
    select day::date + ${e}.starts::time
      from generate_series(greatest(${e}.starts, ${after} at time zone ${e}.zone)::date::timestamp,
        greatest(${e}.starts, ${after} at time zone ${e}.zone)::date + interval '8 days', interval '1 day') day
      where ${e}.repeat = 'weekly' and extract(isodow from day) = any(${e}.days)
    union all
    select ${e}.starts + (n || case ${e}.repeat when 'yearly' then ' years' else ' months' end)::interval
      from generate_series(0, 1 + greatest(0, case ${e}.repeat
        when 'yearly' then extract(year from ${after} at time zone ${e}.zone) - extract(year from ${e}.starts)
        else 12 * (extract(year from ${after} at time zone ${e}.zone) - extract(year from ${e}.starts))
          + extract(month from ${after} at time zone ${e}.zone) - extract(month from ${e}.starts) end)::int) n
      where ${e}.repeat in ('monthly', 'yearly')
  ) times
  where local >= ${e}.starts and local at time zone ${e}.zone > ${after})`;

const ENTRY = `id, kind, content, repeat, days, next_at as "nextAt", session_key as "sessionKey"`;
/** O dia começa às 4h: quem ainda está acordado à 1h está no dia anterior. */
const DAY = "(($1::timestamptz at time zone $2) - interval '4 hours')::date";

export class Agenda {
  readonly #pool: Pool;
  readonly #zone: string;

  constructor(pool: Pool, zone: string) {
    this.#pool = pool;
    this.#zone = zone;
  }

  async create(entry: NewEntry, now = new Date()): Promise<Entry> {
    const content = entry.content.normalize("NFC").trim();
    const { rows: [count] } = await this.#pool.query<{ active: number }>(
      "select count(*)::int as active from memory.agenda where kind = $1 and next_at is not null", [entry.kind]);
    if (count!.active >= MAX_ACTIVE[entry.kind]) throw new Error("A agenda está cheia. Cancele algo antes de marcar mais.");

    const relative = typeof entry.at === "object";
    const at = typeof entry.at === "object" ? String(entry.at.inMinutes) : entry.at;
    const { rows: [saved] } = await this.#pool.query<Entry>(
      `with clock as (select $1::timestamptz as now, $1::timestamptz at time zone $2 as local),
       start as (
         select case
           when $4 then date_trunc('second', local + make_interval(secs => 60 * $3::text::float8))
           when $3::text !~ 'T' then local::date + $3::text::time
             + case when $5 = 'once' and local::date + $3::text::time <= local then interval '1 day' else interval '0' end
           else $3::text::timestamp end as starts from clock),
       new as (
         select starts, $2::text as zone, $5::text as repeat,
           case when $5 <> 'weekly' then '{}'::smallint[]
             when cardinality($6::smallint[]) > 0 then $6::smallint[]
             else array[extract(isodow from starts)::smallint] end as days
         from start)
       insert into memory.agenda (kind, content, starts, zone, repeat, days, next_at, session_key)
       select $7, $8, starts, zone, repeat, days, upcoming.at, $9
       from new, clock, lateral (select ${next("new", "clock.now")} as at) upcoming
       where upcoming.at is not null
       returning ${ENTRY}`,
      [now, this.#zone, at, relative, entry.repeat, [...(entry.days ?? [])], entry.kind, content, entry.sessionKey]);
    if (!saved) throw new Error("Essa data e hora já passaram.");
    return saved;
  }

  /** O que ainda vai acontecer, por ordem. */
  async upcoming(): Promise<Entry[]> {
    return (await this.#pool.query<Entry>(
      `select ${ENTRY} from memory.agenda where next_at is not null order by next_at`)).rows;
  }

  async get(id: string): Promise<Entry | undefined> {
    return (await this.#pool.query<Entry>(
      `select ${ENTRY} from memory.agenda where id = $1 and next_at is not null`, [id])).rows[0];
  }

  /** Deixa de acontecer. O que já se avisou fica no registo. */
  async cancel(id: string): Promise<boolean> {
    return (await this.#pool.query(
      "update memory.agenda set next_at = null where id = $1 and next_at is not null", [id])).rowCount === 1;
  }

  /** Volta a acontecer, na próxima vez que ainda não passou. Falso se já não há nenhuma. */
  async restore(id: string, now = new Date()): Promise<boolean> {
    return (await this.#pool.query(
      `with old as (select * from memory.agenda where id = $1 and next_at is null for update),
       upcoming as (select ${next("old", "$2::timestamptz")} as at from old)
       update memory.agenda a set next_at = upcoming.at from upcoming where a.id = $1 and upcoming.at is not null`, [id, now])).rowCount === 1;
  }

  /** Passa a avisos o que chegou à hora. Se o ASTRO esteve parado, cada entrada avisa uma vez e não uma por dia perdido. */
  async collect(now = new Date()): Promise<void> {
    await this.#pool.query(
      `with due as (select * from memory.agenda where next_at <= $1 for update),
       noticed as (
         insert into memory.notices (agenda_id, due_at) select id, next_at from due on conflict do nothing)
       update memory.agenda a set next_at = ${next("due", "$1::timestamptz")} from due where a.id = due.id`, [now]);
  }

  /** O aviso mais antigo por entregar, contando já esta tentativa. */
  async take(kind: Kind): Promise<Notice | undefined> {
    return (await this.#pool.query<Notice>(
      `update memory.notices n set attempts = n.attempts + 1 from memory.agenda a
       where a.id = n.agenda_id and n.id = (
         select p.id from memory.notices p join memory.agenda q on q.id = p.agenda_id
         where p.settled_at is null and q.kind = $1 order by p.attempts, p.due_at limit 1)
       returning n.id, a.kind, a.content, n.due_at as "dueAt", n.attempts, a.session_key as "sessionKey"`, [kind])).rows[0];
  }

  async settle(id: string, done: { body: string; sessionKey?: string | undefined; external?: boolean }): Promise<void> {
    await this.#pool.query(
      "update memory.notices set settled_at = now(), body = $2, session_key = $3, external = $4 where id = $1",
      [id, done.body, done.sessionKey ?? null, done.external ?? false]);
  }

  /**
   * Avisos que o modelo ainda não conhece: os desta conversa, os que não ficaram em nenhuma e,
   * no resumo da manhã, todos. A mesma resposta pode pedi-los outra vez, ao mudar de modelo.
   */
  async untold(sessionKey: string, runId: string, everywhere: boolean): Promise<Told[]> {
    return (await this.#pool.query<Told>(
      `update memory.notices set told_run = $2
       where settled_at > now() - interval '3 days' and (told_run = $2 or (told_run is null
         and ($3 or session_key is null or session_key = $1)))
       returning body, due_at as "dueAt", external`, [sessionKey, runId, everywhere]))
      .rows.sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
  }

  /** Verdadeiro na primeira conversa do dia, e só nessa resposta. */
  async firstOfDay(runId: string, now = new Date()): Promise<boolean> {
    const { rows: [day] } = await this.#pool.query<{ run_id: string }>(
      `insert into memory.briefings (day, run_id) values (${DAY}, $3)
       on conflict (day) do update set day = excluded.day returning run_id`, [now, this.#zone, runId]);
    return day!.run_id === runId;
  }

  /** Os lembretes de um dia, AAAA-MM-DD, incluindo os que se repetem e tocam antes disso. */
  async on(date: string, now = new Date()): Promise<Coming[]> {
    return (await this.#pool.query<Coming>(
      `select a.content, to_char(upcoming.at at time zone $2, 'HH24:MI') as at from memory.agenda a,
         lateral (select ${next("a", "greatest($3::timestamptz, ($1::date::timestamp at time zone $2) - interval '1 second')")} as at) upcoming
       where a.kind = 'reminder' and a.next_at is not null and upcoming.at < ($1::date + 1)::timestamp at time zone $2 order by upcoming.at`,
      [date, this.#zone, now])).rows;
  }

  /** O que falta até ao fim do dia de hoje. */
  async today(now = new Date()): Promise<Entry[]> {
    return (await this.#pool.query<Entry>(
      `select ${ENTRY} from memory.agenda
       where next_at < (${DAY} + 1 + time '04:00') at time zone $2 order by next_at`, [now, this.#zone])).rows;
  }
}
