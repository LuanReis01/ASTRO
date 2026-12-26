-- vector exige um administrador na primeira instalação; unaccent não.
create extension if not exists vector schema public;
create extension if not exists unaccent schema public;

-- Tira acentos e passa a singular os plurais que o PostgreSQL não reduz em português
-- (reuniões/reunião, pães/pão, hotéis/hotel, animais/animal, viagens/viagem).
create function memory.fold(value text) returns text
language sql immutable parallel safe strict as $$
  select regexp_replace(regexp_replace(regexp_replace(
    public.unaccent('public.unaccent', lower(value)),
    '(o|a)es\M', 'ao', 'g'),
    '([aeo])is\M', '\1l', 'g'),
    'ns\M', 'm', 'g')
$$;

-- As duas formas do texto: com acentos, em que "não" e "é" são ignorados, e simplificada.
create function memory.words(value text) returns tsvector
language sql immutable parallel safe strict as $$
  select to_tsvector('pg_catalog.portuguese', value) || to_tsvector('pg_catalog.portuguese', memory.fold(value))
$$;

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
  search        tsvector not null generated always as (memory.words(content)) stored,
  -- Um texto da Web, de um e-mail ou de um documento nunca vira instrução do utilizador.
  constraint external_is_not_preference check (source_type <> 'external' or kind <> 'preference')
);

create unique index facts_one_active on memory.facts (dedupe_key) where superseded_at is null;
create index facts_lineage on memory.facts (lineage_id);
create index facts_search on memory.facts using gin (search);
