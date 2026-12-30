import type { Pool } from "pg";

export type ResearchStatus = "waiting" | "running" | "done" | "stopped" | "failed";

export interface Finding {
  readonly claim: string;
  readonly url: string;
  readonly quote: string;
  /** O código encontrou a citação no texto da página. */
  readonly confirmed: boolean;
}

/** O que já se fez. Guarda-se depois de cada passo. */
export interface State {
  readonly questions?: readonly string[];
  /** Quantas perguntas já se investigaram. */
  readonly asked?: number;
  /** Quantas vezes já se procurou o que faltava. */
  readonly reviews?: number;
  readonly findings?: readonly Finding[];
  /** O que já gastou do Claude, em tokens equivalentes. */
  readonly spent?: number;
}

export interface Research {
  readonly id: number;
  readonly title: string;
  readonly task: string;
  readonly minutes: number;
  readonly sessionKey: string;
  readonly links: readonly string[];
  readonly status: ResearchStatus;
  readonly finish: boolean;
  readonly notes: readonly string[];
  readonly state: State;
  readonly spentMs: number;
  readonly failures: number;
  readonly report: string | null;
}

/** Cada uma gasta o plano do dono: em fila, uma de cada vez. */
const MOST_ACTIVE = 5;
const MOST_NOTES = 10;
const ROW = `id, title, task, minutes, session_key as "sessionKey", links, status, finish, notes, state, spent_ms as "spentMs", failures, report`;

export class Researches {
  readonly #pool: Pool;
  constructor(pool: Pool) { this.#pool = pool; }

  async add(one: Pick<Research, "title" | "task" | "minutes" | "sessionKey" | "links">): Promise<{ research: Research; ahead: number }> {
    const { rows: [count] } = await this.#pool.query<{ active: number }>("select count(*)::int as active from memory.researches where ended_at is null");
    if (count!.active >= MOST_ACTIVE) throw new Error(`Já há ${MOST_ACTIVE} pesquisas longas na fila. Espere ou pare uma.`);
    const { rows: [research] } = await this.#pool.query<Research>(
      `insert into memory.researches (title, task, minutes, session_key, links) values ($1, $2, $3, $4, $5) returning ${ROW}`,
      [one.title, one.task, one.minutes, one.sessionKey, JSON.stringify(one.links)]);
    return { research: research!, ahead: count!.active };
  }

  /** As que estão a decorrer e as que acabaram há pouco. */
  async recent(): Promise<Research[]> {
    return (await this.#pool.query<Research>(
      `select ${ROW} from memory.researches where ended_at is null or ended_at > now() - interval '30 days'
       order by ended_at desc nulls first, id limit 20`)).rows;
  }

  async get(id: number): Promise<Research | undefined> {
    return (await this.#pool.query<Research>(`select ${ROW} from memory.researches where id = $1`, [id])).rows[0];
  }

  /** A próxima a trabalhar. Uma que ficou a meio de um reinício continua de onde estava. */
  async next(): Promise<Research | undefined> {
    return (await this.#pool.query<Research>(
      `update memory.researches set status = 'running' where id = (
         select id from memory.researches where ended_at is null and (next_at <= now() or finish) order by status, id limit 1)
       returning ${ROW}`)).rows[0];
  }

  async note(id: number, text: string): Promise<boolean> {
    return this.#open(`notes = notes || to_jsonb($2::text)`, id, [text], ` and jsonb_array_length(notes) < ${MOST_NOTES}`);
  }
  async finish(id: number): Promise<boolean> { return this.#open("finish = true", id); }
  async stop(id: number): Promise<boolean> { return this.#open("status = 'stopped', ended_at = now(), posted_at = now()", id); }

  /** Guarda um passo. O tempo conta-se aqui, para um reinício não o devolver. */
  async save(id: number, state: State, workedMs: number): Promise<void> {
    await this.#open("state = $2, spent_ms = spent_ms + $3, failures = 0", id, [JSON.stringify(state), Math.round(workedMs)]);
  }
  /** Tenta mais tarde: o plano pode estar esgotado. */
  async delay(id: number, minutes: number): Promise<void> {
    await this.#open("failures = failures + 1, next_at = now() + make_interval(mins => $2), status = 'waiting'", id, [minutes]);
  }
  /** Só conta se ninguém a parou entretanto. */
  async end(id: number, status: "done" | "failed", report: string): Promise<boolean> {
    return this.#open("status = $2, report = $3, ended_at = now()", id, [status, report]);
  }

  async unposted(): Promise<Research[]> {
    return (await this.#pool.query<Research>(`select ${ROW} from memory.researches where ended_at is not null and posted_at is null order by id`)).rows;
  }
  /** A conversa onde ficou é a que passa a saber do resultado. */
  async posted(id: number, sessionKey?: string): Promise<void> {
    await this.#pool.query("update memory.researches set posted_at = now(), session_key = coalesce($2, session_key) where id = $1", [id, sessionKey ?? null]);
  }

  /** Resultados desta conversa que o modelo ainda não conhece. A mesma resposta pode pedi-los outra vez, ao mudar de modelo. */
  async untold(sessionKey: string, runId: string): Promise<Research[]> {
    return (await this.#pool.query<Research>(
      `update memory.researches set told_run = $2 where session_key = $1 and status in ('done', 'failed') and posted_at > now() - interval '3 days'
         and (told_run is null or told_run = $2) returning ${ROW}`, [sessionKey, runId])).rows;
  }

  async #open(change: string, id: number, values: readonly unknown[] = [], also = ""): Promise<boolean> {
    return (await this.#pool.query(`update memory.researches set ${change} where id = $1 and ended_at is null${also}`, [id, ...values])).rowCount === 1;
  }
}
