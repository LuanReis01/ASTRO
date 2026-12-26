/** Candidatos de cada pesquisa antes de as juntar. */
const CANDIDATES = 50;
/** Constante habitual da Reciprocal Rank Fusion: atenua a diferença entre os primeiros lugares. */
const RRF = 60;

/** Qualquer palavra da pergunta conta ("|"), com e sem acentos; ts_rank ordena por quantas acertam. */
const BY_TEXT = `
  query as (
    select replace(plainto_tsquery('pg_catalog.portuguese', $1)::text, '&', '|')::tsquery
        || replace(plainto_tsquery('pg_catalog.portuguese', memory.fold($1))::text, '&', '|')::tsquery as q
  ),
  by_text as (
    select id, row_number() over (order by ts_rank(search, q) desc, created_at desc) as place
    from memory.facts, query
    where superseded_at is null and search @@ q
    order by place limit ${CANDIDATES}
  )`;

/** Parâmetros: pergunta, limite. */
export const TEXT_SEARCH = `
  with ${BY_TEXT}
  select f.* from by_text join memory.facts f using (id) order by place limit $2`;

/** Parâmetros: pergunta, limite, modelo, vetor da pergunta. */
export const HYBRID_SEARCH = `
  with ${BY_TEXT},
  by_meaning as (
    select f.id, row_number() over (order by e.embedding <=> $4::vector, f.created_at desc) as place
    from memory.embeddings e join memory.facts f on f.id = e.fact_id
    where e.model = $3 and f.superseded_at is null
    order by place limit ${CANDIDATES}
  )
  select f.*
  from by_text t full join by_meaning m using (id) join memory.facts f using (id)
  order by coalesce(1.0 / (${RRF} + t.place), 0) + coalesce(1.0 / (${RRF} + m.place), 0) desc, f.created_at desc
  limit $2`;
