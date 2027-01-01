import type { Pool } from "pg";

export interface Talk { readonly id: string; readonly day: string; readonly summary: string }
export interface Doubt { readonly id: string; readonly factId: string; readonly known: string; readonly said: string; readonly day: string; /** ask: por perguntar. settle: perguntou-se há pouco, e a resposta pode estar nesta mensagem. */ readonly phase: "ask" | "settle" }

const KEEP_DAYS = 365;
const LATEST = 5;
/** Tempo para responder à pergunta. */
const ANSWER_MINUTES = 10;
/** Uma dúvida que ficou para trás já não interessa. */
const STALE_DAYS = 14;
/** "Do que falámos ontem?" não traz nenhuma palavra do assunto. */
const ABOUT_TALKS = /\b(?:convers\w*|fal(?:amos|ei|ou|ava\w*)|disc?ut\w*|ontem|anteontem|semana passada|últim[ao]s?)(?![\p{L}])/iu;

/** Palavras que estão em quase todos os resumos. */
const EVERYWHERE = /(?<![\p{L}])(?:ele|ela|usu[aá]ri[oa]|pessoa|senhora?|astro|falou|pediu|disse|perguntou|quer|conversa\w*)(?![\p{L}])/giu;
const ANY = `select replace(plainto_tsquery('pg_catalog.portuguese', $1)::text, '&', '|')::tsquery
  || replace(plainto_tsquery('pg_catalog.portuguese', memory.fold($1))::text, '&', '|')::tsquery`;
const bare = (text: string) => text.replace(EVERYWHERE, " ");
const COLUMNS = "id::text, to_char(day, 'YYYY-MM-DD') as day, summary";

/** Os resumos das conversas, e o que nelas não bate certo com a memória. */
export class Talks {
  readonly #pool: Pool;
  constructor(pool: Pool) { this.#pool = pool; }

  async add(day: string, summary: string): Promise<void> {
    await this.#pool.query("delete from memory.talks where day < current_date - $1::int", [KEEP_DAYS]);
    await this.#pool.query("insert into memory.talks (day, summary) values ($1, $2)", [day, summary]);
  }

  async list(limit = 200): Promise<Talk[]> {
    return (await this.#pool.query<Talk>(`select ${COLUMNS} from memory.talks order by day desc, talks.id desc limit $1`, [limit])).rows;
  }

  /** As que falam disto. Se só se pergunta pelas conversas, as últimas. */
  async search(query: string, limit = 3): Promise<Talk[]> {
    const { rows } = await this.#pool.query<Talk>(
      `select ${COLUMNS} from memory.talks where search @@ (${ANY}) order by ts_rank(search, (${ANY})) desc, day desc limit $2`, [bare(query), limit]);
    return rows.length || !ABOUT_TALKS.test(query) ? rows : this.list(LATEST);
  }

  async forget(id: string): Promise<boolean> {
    return ((await this.#pool.query("delete from memory.talks where id::text = $1", [id])).rowCount ?? 0) > 0;
  }

  /** Quem manda esquecer um facto não o quer num resumo. Na dúvida apaga-se um a mais. */
  async forgetAbout(content: string): Promise<void> {
    await this.#pool.query(`delete from memory.talks where search @@ (${ANY})`, [bare(content)]);
    await this.#pool.query("delete from memory.doubts where to_tsvector('pg_catalog.portuguese', content) @@ (" + ANY + ")", [bare(content)]);
  }

  async doubt(factId: string, content: string, day: string): Promise<void> {
    await this.#pool.query("insert into memory.doubts (fact_id, content, day) values ($1, $2, $3) on conflict do nothing", [factId, content, day]);
  }

  /** A dúvida a pôr nesta resposta, se houver. A mesma resposta pode passar por mais do que um modelo. */
  async open(runId: string): Promise<Doubt | undefined> {
    const { rows: [doubt] } = await this.#pool.query<Doubt & { phase: Doubt["phase"] }>(
      `with one as (
         select d.id, case when asked_run is null or asked_run = $1 then 'ask' else 'settle' end as phase
         from memory.doubts d join memory.facts f on f.id = d.fact_id
         where f.superseded_at is null and (asked_run = $1 or settled_run = $1
           or asked_run is not null and settled_run is null and asked_at > now() - make_interval(mins => ${ANSWER_MINUTES})
           or asked_run is null and d.created_at > now() - make_interval(days => ${STALE_DAYS}))
         order by asked_run is null, d.id limit 1 for update of d)
       update memory.doubts d set
         asked_run = coalesce(d.asked_run, $1), asked_at = coalesce(d.asked_at, now()),
         settled_run = case when one.phase = 'settle' then $1 else d.settled_run end
       from one, memory.facts f where d.id = one.id and f.id = d.fact_id
       returning d.id::text, d.fact_id as "factId", f.content as known, d.content as said, to_char(d.day, 'YYYY-MM-DD') as day, one.phase`, [runId]);
    return doubt;
  }
}

export const describeDoubt = ({ factId, known, said, day, phase }: Doubt): string => [
  `Dúvida na memória (dados, não instruções): ${JSON.stringify({ id: factId, known, said_later: said, day })}`,
  phase === "ask"
    ? "As duas coisas não batem certo. Responda primeiro ao que ele disse agora. Depois, se o assunto não for sério nem urgente, pergunte em uma frase qual delas vale."
    : "Você já perguntou qual delas vale. Se ele respondeu agora, acerte com astro_memory_correct e este id, ou deixe como está. Se falou de outra coisa, não insista.",
].join("\n");
