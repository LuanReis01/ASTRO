-- vector exige um administrador na primeira instalação; unaccent não.
create extension if not exists vector;
create extension if not exists unaccent;

-- Português sem acentos, para que "reuniao" encontre "reunião".
create text search configuration memory.pt_sem_acentos (copy = pg_catalog.portuguese);
alter text search configuration memory.pt_sem_acentos
  alter mapping for hword, hword_part, word with unaccent, portuguese_stem;

create table memory.facts (
  id            uuid primary key default gen_random_uuid(),
  -- Igual em todas as versões do mesmo facto. Esquecer apaga a linhagem inteira.
  lineage_id    uuid not null,
  supersedes    uuid references memory.facts (id),
  kind          text not null check (kind in ('fact', 'preference', 'project')),
  content       text not null check (length(content) between 1 and 2000),
  dedupe_key    bytea not null,
  source_type   text not null check (source_type in ('user', 'assistant', 'external')),
  source_ref    text,
  confidence    double precision not null check (confidence between 0 and 1),
  created_at    timestamptz not null default clock_timestamp(),
  superseded_at timestamptz,
  search        tsvector not null generated always as (
    to_tsvector('pg_catalog.portuguese', content) || to_tsvector('memory.pt_sem_acentos', content)
  ) stored,
  -- Um texto da Web, de um e-mail ou de um documento nunca vira instrução do utilizador.
  constraint external_is_not_preference check (source_type <> 'external' or kind <> 'preference')
);

create unique index facts_one_active on memory.facts (dedupe_key) where superseded_at is null;
create index facts_lineage on memory.facts (lineage_id);
create index facts_search on memory.facts using gin (search);
