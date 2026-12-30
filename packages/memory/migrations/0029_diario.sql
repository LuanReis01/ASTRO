-- O que o ASTRO fez e avisou, para responder a "o que você fez hoje?". Guarda-se 90 dias.
create table memory.diary (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null check (kind in ('action', 'notice')),
  what text not null check (length(what) between 1 and 300)
);
create index on memory.diary (at);
