-- Rotinas da casa, cada uma autorizada pelo dono quando se guarda. Ficam neste esquema para entrarem nas cópias de segurança.
create table memory.home_routines (
  -- O nome sem acentos nem maiúsculas, que é como se diz.
  key text primary key,
  name text not null check (length(name) between 1 and 60),
  steps jsonb not null check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) between 1 and 12),
  -- Hora local e dias da semana, de 1 (segunda) a 7 (domingo). Sem hora, só corre a pedido.
  at time,
  days smallint[] not null default '{}' check ((at is null) = (cardinality(days) = 0)),
  zone text not null,
  next_at timestamptz check ((at is null) = (next_at is null)),
  last_at timestamptz,
  -- O que falhou da última vez.
  last_failures text[] not null default '{}',
  created_at timestamptz not null default now()
);
create index on memory.home_routines (next_at) where next_at is not null;
