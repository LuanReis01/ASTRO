import type { Pool, PoolClient } from "pg";
import { alike } from "./alike.ts";
import { UNSURE, type Outcome } from "./handoff.ts";
import type { Proposal } from "./research.ts";
import type { Settled } from "./settled.ts";

export type Status = "proposed" | "approved" | "rejected" | "done";
export interface Improvement extends Proposal {
  readonly number: number;
  readonly status: Status;
  readonly adjustments: string | null;
  /** Foi o dono que a pediu. As palavras dele estão em `adjustments`. */
  readonly asked: boolean;
  /** Como acabou, se já acabou. */
  readonly outcome: string | null;
}
export interface Ended {
  readonly number: number;
  readonly title: string;
  readonly status: Status;
  readonly outcome: string;
  /** O que o dono disse ao pedi-la, se foi ele. */
  readonly words: string | null;
}
/** Como ficou um pedido dele. `alike`: já havia um parecido. `full`: hoje já seguiram os que podiam seguir sozinhos. */
export interface Suggested { readonly improvement: Improvement; readonly alike?: true; readonly full?: true }
/** Uma melhoria aprovada, e em que ponto está a entrega a quem a constrói. */
export interface Delivery {
  readonly state: "waiting" | "sending" | "sent" | "failed";
  readonly url: string | null;
  readonly note: string | null;
}
export interface DeliveryNews extends Delivery {
  readonly number: number;
  readonly title: string;
  readonly sessionKey: string | null;
  /** Foi o dono que a pediu. */
  readonly asked: boolean;
  /** Quando se soube o resultado. */
  readonly at: Date;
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
/** Quantos pedidos dele seguem num dia sem cartão. Cada um gasta do plano como uma conversa grande. */
const ALONE_PER_DAY = 3;
/** Ele pode responder "sim" logo, ou falar primeiro de outra coisa. */
const OFFERS = 3;
/** Enquanto uma pesquisa corre, outra não começa. Se o ASTRO parar a meio, recomeça depois disto. */
const LEASE = "20 minutes";
/** Um pedido que não acabou neste tempo ficou a meio, por exemplo porque o ASTRO reiniciou. */
const SENDING = "5 minutes";
/** De meia em meia hora, isto dá um dia. */
const MAX_DELIVERIES = 48;
/** O que se escreve numa melhoria pedida por ele, em vez do que a pesquisa diria. */
const HERS = ["Foi o usuário que pediu.", "O que o usuário pediu, nas palavras dele, em ajustes_do_dono.", "Ainda por avaliar."] as const;
const COLUMNS = "number, title, news, benefit, change, risk, sources, status, adjustments, asked, outcome";

/** As próximas 10h de domingo, na hora local. */
const NEXT_WEEK = `(select sunday + case when sunday <= local then interval '7 days' else interval '0' end
  from (select local, date_trunc('week', local) + interval '6 days 10 hours' as sunday from (select $2::timestamptz at time zone $1 as local) c) s) at time zone $1`;
/** A primeira vez não espera pelo domingo. */
const NEXT_MORNING = `(select local::date + time '10:00' + case when local::time >= time '10:00' then interval '1 day' else interval '0' end
  from (select $2::timestamptz at time zone $1 as local) c) at time zone $1`;

export class Improvements {
  readonly #pool: Pool;
  readonly #zone: string;
  readonly #settled: readonly Settled[];
  #prepared: Promise<void> | undefined;

  constructor(pool: Pool, zone: string, settled: readonly Settled[] = []) {
    this.#settled = settled;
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

  /** Marca a primeira pesquisa, se ainda não houver nenhuma, e fecha o que acabou desde a versão anterior. */
  prepare(now = new Date()): Promise<void> {
    return (this.#prepared ??= this.#plan(now).catch((error: unknown) => { this.#prepared = undefined; throw error; }));
  }

  async #plan(now: Date): Promise<void> {
    await this.#pool.query(`insert into memory.improvement_plan (next_at) values (${NEXT_MORNING}) on conflict do nothing`, [this.#zone, now]);
    for (const { title, status, outcome } of this.#settled) {
      // Só uma vez: se o dono a voltar a pedir depois disto, é um pedido novo, e só outro fim a fecha.
      await this.#pool.query(
        `update memory.improvements set status = $2, outcome = $3, outcome_told_at = null, decided_at = coalesce(decided_at, $4)
         where lower(title) = lower($1) and status in ('proposed', 'approved') and outcome is distinct from $3`, [title, status, outcome, now]);
    }
  }

  /** As que acabaram sem o dono o saber ainda. */
  async untoldEnded(): Promise<{ readonly sessionKey: string | null; readonly ended: readonly Ended[] } | undefined> {
    const { rows } = await this.#pool.query<Ended & { sessionKey: string | null }>(
      `select i.number, i.title, i.status, i.outcome, case when i.asked then i.adjustments end as words, p.session_key as "sessionKey" from memory.improvements i cross join memory.improvement_plan p
       where i.outcome is not null and i.outcome_told_at is null order by i.number`);
    return rows.length === 0 ? undefined : { sessionKey: rows[0]!.sessionKey, ended: rows };
  }

  async toldEnded(numbers: readonly number[]): Promise<void> {
    await this.#pool.query("update memory.improvements set outcome_told_at = now(), offers = case when asked and status = 'done' then $2::int else 0 end where number = any($1)", [numbers, OFFERS]);
  }

  /** O que ele pediu e já se pode fazer. Lembra-se em poucas mensagens, e só no dia em que se avisou. */
  async ready(): Promise<ReadonlyArray<Pick<Ended, "number" | "title" | "words">>> {
    return (await this.#pool.query(
      `update memory.improvements set offers = offers - 1 where offers > 0 and outcome_told_at > now() - interval '1 day'
       returning number, title, adjustments as words`)).rows;
  }

  /** Há alguma aprovada por entregar? */
  async hasDelivery(now = new Date()): Promise<boolean> {
    return (await this.#pool.query(
      `select 1 from memory.improvements i where status = 'approved'
         and not exists (select 1 from memory.improvement_handoffs h where h.number = i.number and (state in ('sent', 'failed') or state = 'waiting' and next_at > $1)) limit 1`, [now])).rowCount === 1;
  }

  /**
   * Regista um pedido do próprio dono, com as palavras dele. Com `alone`, segue já para quem constrói; sem isso, espera aprovação.
   * Se já existe com o mesmo título, ou com um parecido e não é `different`, devolve essa. Uma que ele tinha recusado, ou que se pôs de parte, recomeça.
   */
  async suggest(title: string, words: string, { alone = false, different = false } = {}, now = new Date()): Promise<Suggested> {
    return this.#inside(async (db) => {
      await db.query("lock table memory.improvements in share row exclusive mode");
      const { rows: all } = await db.query<Improvement>(`select ${COLUMNS} from memory.improvements order by number`);
      const same = all.find((one) => one.title.toLowerCase() === title.toLowerCase());
      const like = different ? undefined : all.find((one) => (one.status === "proposed" || one.status === "approved") && alike(one.title, title));
      // Uma proposta que veio da Internet só segue com o cartão, mesmo que ele peça o mesmo.
      if (same && same.status !== "rejected" && !(same.status === "proposed" && same.asked && alone)) return { improvement: same };
      if (!same && like) return { improvement: like, alike: true };
      const { rowCount: today } = await db.query(
        "select 1 from memory.improvements where alone and (decided_at at time zone $1)::date = ($2::timestamptz at time zone $1)::date", [this.#zone, now]);
      const full = alone && (today ?? 0) >= ALONE_PER_DAY;
      const goes = alone && !full;
      const decided = [goes ? "approved" : "proposed", goes ? now : null, goes];
      const done = (improvement: Improvement): Suggested => ({ improvement, ...(full && { full }) });
      if (same) {
        await db.query("delete from memory.improvement_handoffs where number = $1", [same.number]);
        return done((await db.query<Improvement>(
          `update memory.improvements set asked = true, adjustments = $2, news = $3, benefit = $3, change = $4, risk = $5, sources = '[]', status = $6, decided_at = $7, alone = $8
           where number = $1 returning ${COLUMNS}`, [same.number, words, ...HERS, ...decided])).rows[0]!);
      }
      const { rows: [run] } = await db.query<{ id: string }>("insert into memory.improvement_runs (told_at) values (now()) returning id");
      return done((await db.query<Improvement>(
        `insert into memory.improvements (number, run_id, title, news, benefit, change, risk, sources, asked, adjustments, status, decided_at, alone)
         select coalesce(max(number), 0) + 1, $1, $2, $3, $3, $4, $5, '[]', true, $6, $7, $8, $9 from memory.improvements returning ${COLUMNS}`,
        [run!.id, title, ...HERS, words, ...decided])).rows[0]!);
    });
  }

  /** A última conversa da pessoa: é lá que se contam as novidades. */
  async follow(sessionKey: string): Promise<void> {
    await this.prepare();
    await this.#pool.query("update memory.improvement_plan set session_key = $1 where session_key is distinct from $1", [sessionKey]);
  }

  /** A conversa onde se lhe fala. */
  async where(): Promise<string | null> {
    return (await this.#pool.query<{ key: string | null }>("select session_key as key from memory.improvement_plan")).rows[0]?.key ?? null;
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
      return this.finish([], `Tentei procurar novidades ${attempt} vezes e não consegui. Volto a tentar no próximo domingo, ou quando o senhor pedir.`, now);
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

  /** As que esperam resposta e as aprovadas. As recusadas e as feitas não voltam a aparecer. */
  async open(): Promise<Array<Improvement & { delivery: Delivery | null }>> {
    return (await this.#pool.query<Improvement & { delivery: Delivery | null }>(
      `select ${COLUMNS}, (select json_build_object('state', state, 'url', url, 'note', note) from memory.improvement_handoffs h where h.number = i.number) as delivery
       from memory.improvements i where status in ('proposed', 'approved') order by number`)).rows;
  }

  /** As que já se contaram e ainda não têm resposta. */
  async waiting(): Promise<number[]> {
    return (await this.#pool.query<{ number: number }>(
      `select number from memory.improvements i join memory.improvement_runs r on r.id = i.run_id
       where status = 'proposed' and told_at is not null order by number`)).rows.map((row) => row.number);
  }

  /**
   * O título tem de ser o da proposta: é por ele que a pessoa sabe o que está a decidir.
   * Depois de entregue já não muda. Se a entrega falhou, aprovar outra vez volta a tentá-la.
   */
  async decide(number: number, title: string, status: "approved" | "rejected", adjustments?: string): Promise<Improvement | "delivered" | "ended" | undefined> {
    return this.#inside(async (db) => {
      const { rows: [found] } = await db.query<{ status: Status }>("select status from memory.improvements where number = $1 and title = $2 for update", [number, title]);
      if (!found) return undefined;
      if (found.status === "done") return "ended";
      if ((await db.query("select 1 from memory.improvement_handoffs where number = $1 and state in ('sending', 'sent')", [number])).rowCount) return "delivered";
      await db.query("delete from memory.improvement_handoffs where number = $1", [number]);
      return (await db.query<Improvement>(
        // As palavras com que ele a pediu não se perdem: é por elas que se constrói.
        `update memory.improvements set status = $2, decided_at = now(),
           adjustments = case when asked then concat_ws(E'\\n', adjustments, $3::text) else $3 end where number = $1 returning ${COLUMNS}`,
        [number, status, adjustments ?? null])).rows[0];
    });
  }

  /** Fica com uma melhoria aprovada para a entregar. Marca-a antes de o pedido sair, para nunca sair duas vezes. */
  async claimDelivery(now = new Date()): Promise<(Improvement & { attempts: number }) | undefined> {
    return this.#inside(async (db) => {
      await db.query(`update memory.improvement_handoffs set state = 'failed', note = $2 where state = 'sending' and next_at < $1::timestamptz - interval '${SENDING}'`, [now, UNSURE]);
      const { rows: [next] } = await db.query<Improvement>(
        `select ${COLUMNS} from memory.improvements i where status = 'approved'
           and not exists (select 1 from memory.improvement_handoffs h where h.number = i.number and (state <> 'waiting' or next_at > $1))
         order by number limit 1 for update`, [now]);
      if (!next) return undefined;
      const { rows: [row] } = await db.query<{ attempts: number }>(
        `insert into memory.improvement_handoffs (number, state, next_at) values ($1, 'sending', $2)
         on conflict (number) do update set state = 'sending', next_at = $2, attempts = improvement_handoffs.attempts + 1
           where improvement_handoffs.state = 'waiting' and improvement_handoffs.next_at <= $2 returning attempts`, [next.number, now]);
      // Outro pedido ficou com ela entretanto.
      return row && { ...next, attempts: row.attempts };
    });
  }

  async delivered(number: number, attempts: number, outcome: Outcome, now = new Date()): Promise<void> {
    const done: Outcome = outcome.kind === "later" && attempts >= MAX_DELIVERIES ? { kind: "failed", why: "o serviço não aceitou o pedido durante um dia" } : outcome;
    const seconds = done.kind === "later" ? Math.min(Math.max(done.seconds, 30 * 60), 24 * 3600) : 0;
    await this.#pool.query(
      `update memory.improvement_handoffs set state = $2, url = $3, note = $4, next_at = $5::timestamptz + make_interval(secs => $6) where number = $1`,
      [number, done.kind === "later" ? "waiting" : done.kind, done.kind === "sent" ? done.url : null, done.kind === "failed" ? done.why : null, now, seconds]);
  }

  async untoldDelivery(): Promise<DeliveryNews | undefined> {
    return (await this.#pool.query<DeliveryNews>(
      `select h.number, i.title, i.asked, h.state, h.url, h.note, h.next_at as at, p.session_key as "sessionKey"
       from memory.improvement_handoffs h join memory.improvements i using (number) cross join memory.improvement_plan p
       where h.state in ('sent', 'failed') and h.told_at is null order by h.number limit 1`)).rows[0];
  }

  async toldDelivery(number: number): Promise<void> {
    await this.#pool.query("update memory.improvement_handoffs set told_at = now() where number = $1", [number]);
  }
}
