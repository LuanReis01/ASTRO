import type { Pool } from "pg";
import type { Procedure } from "@astro/memory";
import type { Errand } from "./errands.ts";
import type { Worker } from "./work.ts";

export type ResearchStatus = "waiting" | "running" | "done" | "stopped" | "failed";

export interface Finding {
  readonly claim: string;
  readonly url: string;
  readonly quote: string;
  /** O código encontrou a citação no texto da página. */
  readonly confirmed: boolean;
}

/** Uma etapa de um trabalho com vários agentes. Sem estado, ainda não se fez. */
export interface Step {
  readonly agent: Worker;
  readonly goal: string;
  readonly status?: "done" | "failed";
  readonly result?: string;
  /** As páginas que a pesquisa abriu mesmo. */
  readonly pages?: readonly string[];
  /** O nome com que ficou guardado o programa que correu. */
  readonly program?: string;
  /** O que o programa escreveu, tal e qual. */
  readonly printed?: string;
}

export interface Entry { readonly at: string; readonly text: string }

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
  /** Como a pessoa ensinou a fazer isto, tal como estava quando pediu. */
  readonly skill?: Procedure;
  readonly steps?: readonly Step[];
  /** Como se sabe que está feito, quando a pessoa não disse. */
  readonly criterion?: string;
  readonly checks?: number;
  /** O resultado escrito, à espera do auditor. */
  readonly draft?: string;
  /** O que o auditor mandou corrigir. */
  readonly problems?: readonly string[];
  /** O que um só agente tem de fazer, num pedido curto. */
  readonly errand?: Errand;
  /** A conclusão, tal como se diz em voz alta. */
  readonly aloud?: string;
  readonly verdict?: { readonly met: boolean; readonly why: string; readonly problems?: readonly string[] };
}

/** Um trabalho em segundo plano: uma pesquisa longa, um pedido com vários agentes, ou o pedido curto a um só. */
export interface Research {
  readonly id: number;
  readonly kind: "research" | "work" | "errand";
  readonly createdAt: Date;
  readonly doneWhen: string;
  readonly documents: readonly string[];
  /** Em pausa, a pedido da pessoa. */
  readonly held: boolean;
  readonly log: readonly Entry[];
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
const MOST_ERRANDS = 4;
const MOST_NOTES = 10;
const MOST_LOG = 200;
const ROW = `id, title, task, minutes, session_key as "sessionKey", links, status, finish, notes, state, spent_ms as "spentMs", failures, report, kind, done_when as "doneWhen", documents, held, log, created_at as "createdAt"`;
/** Junta uma linha ao registo, com a hora da base de dados. */
const logs = (value: string) => `log = case when jsonb_array_length(log) < ${MOST_LOG} then log || (select coalesce(jsonb_agg(jsonb_build_object('at', now(), 'text', line)), '[]') from jsonb_array_elements_text(${value}) line) else log end`;
const said = (text: string) => logs(`'["${text}"]'::jsonb`);

export class Researches {
  readonly #pool: Pool;
  constructor(pool: Pool) { this.#pool = pool; }

  async add(one: Pick<Research, "title" | "task" | "minutes" | "sessionKey" | "links"> & Partial<Pick<Research, "kind" | "doneWhen" | "documents" | "state">>): Promise<{ research: Research; ahead: number }> {
    const { rows: [count] } = await this.#pool.query<{ active: number }>("select count(*)::int as active from memory.researches where ended_at is null and (kind = 'errand') = $1", [one.kind === "errand"]);
    const most = one.kind === "errand" ? MOST_ERRANDS : MOST_ACTIVE;
    if (count!.active >= most) throw new Error(`Já há ${most} trabalhos em segundo plano. Espere ou pare um.`);
    const { rows: [research] } = await this.#pool.query<Research>(
      `insert into memory.researches (title, task, minutes, session_key, links, kind, done_when, documents, state) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning ${ROW}`,
      [one.title, one.task, one.minutes, one.sessionKey, JSON.stringify(one.links), one.kind ?? "research", one.doneWhen ?? "", JSON.stringify(one.documents ?? []), JSON.stringify(one.state ?? {})]);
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
         select id from memory.researches where ended_at is null and kind <> 'errand' and not held and (next_at <= now() or finish) order by status, id limit 1)
       returning ${ROW}`)).rows[0];
  }

  /** O próximo pedido curto, sem os que já se estão a fazer. Um que ficou a meio de um reinício recomeça. */
  async nextErrand(busy: readonly number[]): Promise<Research | undefined> {
    return (await this.#pool.query<Research>(
      `update memory.researches set status = 'running' where id = (
         select id from memory.researches where ended_at is null and kind = 'errand' and not held and id <> all($1) order by id limit 1)
       returning ${ROW}`, [busy])).rows[0];
  }

  /** Os que ainda não acabaram. */
  async active(): Promise<Research[]> {
    return (await this.#pool.query<Research>(`select ${ROW} from memory.researches where ended_at is null order by id`)).rows;
  }

  async note(id: number, text: string): Promise<boolean> {
    return this.#open(`notes = notes || to_jsonb($2::text)`, id, [text], ` and jsonb_array_length(notes) < ${MOST_NOTES}`);
  }
  async finish(id: number): Promise<boolean> { return this.#open(`finish = true, held = false, ${said("Pediu-me para acabar já, com o que houver")}`, id); }
  /** Solta a vez: outro da fila pode avançar. */
  async pause(id: number): Promise<boolean> { return this.#open(`held = true, status = 'waiting', ${said("Em pausa, a seu pedido")}`, id, [], " and not held"); }
  async resume(id: number): Promise<boolean> { return this.#open(`held = false, next_at = now(), ${said("Continuo de onde parei")}`, id, [], " and held"); }
  async stop(id: number): Promise<boolean> { return this.#open(`status = 'stopped', held = false, ended_at = now(), posted_at = now(), ${said("Parado, a seu pedido")}`, id); }

  /** Guarda um passo. O tempo conta-se aqui, para um reinício não o devolver. */
  async save(id: number, state: State, workedMs: number, log: readonly string[] = []): Promise<void> {
    await this.#open(`state = $2, spent_ms = spent_ms + $3, failures = 0, ${logs("$4::jsonb")}`, id, [JSON.stringify(state), Math.round(workedMs), JSON.stringify(log)]);
  }
  /** Tenta mais tarde: o plano pode estar esgotado. */
  async delay(id: number, minutes: number, why: string): Promise<void> {
    await this.#open(`failures = failures + 1, next_at = now() + make_interval(mins => $2), status = 'waiting', ${logs("$3::jsonb")}`, id, [minutes, JSON.stringify([why])]);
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
