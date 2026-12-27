/** Candidatos de cada pesquisa antes de as juntar. */
const CANDIDATES = 50;
/**
 * Reciprocal Rank Fusion: cada pesquisa dá pontos conforme o lugar em que pôs o facto.
 * O texto pesa menos porque palavras comuns criam falsos acertos. Valores escolhidos
 * com as perguntas de TUNING, em eval/dataset.ts.
 */
const RRF = 10;
const TEXT_WEIGHT = 0.3;

/** Qualquer palavra da pergunta conta ("|"), com e sem acentos; ts_rank ordena por quantas acertam. */
const BY_TEXT = `
  query as (
    select replace(plainto_tsquery('pg_catalog.portuguese', $1)::text, '&', '|')::tsquery
        || replace(plainto_tsquery('pg_catalog.portuguese', memory.fold($1))::text, '&', '|')::tsquery as q
  ),
  by_text as (
    select id, row_number() over (order by ts_rank(search, q) desc, created_at desc) as place
    from memory.facts, query
    where superseded_at is null and search @@ q and ($3::boolean or source_type <> 'external')
    order by place limit ${CANDIDATES}
  )`;

/** Parâmetros: pergunta, limite, incluir externos. */
export const TEXT_SEARCH = `
  with ${BY_TEXT}
  select f.* from by_text join memory.facts f using (id) order by place limit $2`;

/** Parâmetros: pergunta, limite, incluir externos, modelo, vetor da pergunta. */
export const HYBRID_SEARCH = `
  with ${BY_TEXT},
  by_meaning as (
    select f.id, row_number() over (order by e.embedding <=> $5::vector, f.created_at desc) as place
    from memory.embeddings e join memory.facts f on f.id = e.fact_id
    where e.model = $4 and f.superseded_at is null and ($3::boolean or f.source_type <> 'external')
    order by place limit ${CANDIDATES}
  )
  select f.*
  from by_text t full join by_meaning m using (id) join memory.facts f using (id)
  order by coalesce(${TEXT_WEIGHT} / (${RRF} + t.place), 0) + coalesce(1.0 / (${RRF} + m.place), 0) desc, f.created_at desc
  limit $2`;
