-- Do que se falou em cada conversa, em uma ou duas frases.
create table memory.talks (
  id bigint generated always as identity primary key,
  day date not null,
  summary text not null check (summary <> ''),
  search tsvector generated always as (
    to_tsvector('pg_catalog.portuguese', summary) || to_tsvector('pg_catalog.portuguese', memory.fold(summary))
  ) stored,
  created_at timestamptz not null default now()
);
create index on memory.talks using gin (search);

-- O que a pessoa disse depois e não bate certo com uma memória. Pergunta-se uma vez.
create table memory.doubts (
  id bigint generated always as identity primary key,
  fact_id uuid not null references memory.facts (id) on delete cascade,
  content text not null,
  day date not null,
  asked_run text,
  asked_at timestamptz,
  settled_run text,
  created_at timestamptz not null default now(),
  unique (fact_id, content)
);
