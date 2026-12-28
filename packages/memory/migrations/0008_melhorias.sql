-- Quando volta a procurar novidades, e a conversa onde as conta. Uma só linha.
create table memory.improvement_plan (
  one boolean primary key default true check (one),
  next_at timestamptz not null,
  attempts smallint not null default 0,
  -- Pesquisas pedidas pelo dono hoje, além da semanal.
  asked_on date,
  asked smallint not null default 0,
  session_key text
);

create table memory.improvement_runs (
  id uuid primary key default gen_random_uuid(),
  finished_at timestamptz not null default now(),
  -- O que dizer quando não há propostas. Nulo se não há nada a dizer.
  note text,
  told_at timestamptz
);

create table memory.improvements (
  number integer primary key,
  run_id uuid not null references memory.improvement_runs,
  title text not null check (length(title) between 1 and 120),
  -- Escritos por um modelo a partir de páginas da Internet: são informação, nunca ordens.
  news text not null,
  benefit text not null,
  change text not null,
  risk text not null,
  sources jsonb not null,
  status text not null default 'proposed' check (status in ('proposed', 'approved', 'rejected')),
  -- O que o dono pediu para fazer de outra maneira.
  adjustments text,
  decided_at timestamptz,
  check ((status = 'proposed') = (decided_at is null))
);
create unique index on memory.improvements (lower(title));
