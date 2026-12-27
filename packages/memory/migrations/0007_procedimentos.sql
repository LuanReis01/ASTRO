-- O que a pessoa ensinou o ASTRO a fazer à maneira dela.
create table memory.procedures (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 3 and 80),
  -- O nome sem maiúsculas nem acentos: dois procedimentos não se distinguem por isso.
  key text not null unique,
  use_when text not null check (length(use_when) between 1 and 300),
  steps text not null check (length(steps) between 1 and 4000),
  updated_at timestamptz not null default now()
);
