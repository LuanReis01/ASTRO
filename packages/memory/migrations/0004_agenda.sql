-- Lembretes e tarefas agendadas. Ficam neste esquema para entrarem nas cópias de segurança.
create table memory.agenda (
  id uuid primary key default gen_random_uuid(),
  -- reminder: um aviso com este texto. task: um pedido que o ASTRO cumpre sozinho à hora marcada.
  kind text not null check (kind in ('reminder', 'task')),
  content text not null check (length(content) between 1 and 1000),
  -- Hora local. A hora real de cada vez calcula-se no fuso, para resistir à mudança da hora.
  starts timestamp not null,
  zone text not null,
  repeat text not null check (repeat in ('once', 'weekly', 'monthly', 'yearly')),
  -- Dias da semana, de 1 (segunda) a 7 (domingo), quando se repete por semana.
  days smallint[] not null default '{}' check (repeat <> 'weekly' or cardinality(days) > 0),
  -- Nulo quando já não há próxima vez.
  next_at timestamptz,
  session_key text not null,
  created_at timestamptz not null default now()
);
create index on memory.agenda (next_at) where next_at is not null;

-- Cada vez que uma entrada chega à hora. Sobrevive a um reinício a meio da entrega.
create table memory.notices (
  id uuid primary key default gen_random_uuid(),
  agenda_id uuid not null references memory.agenda on delete cascade,
  due_at timestamptz not null,
  attempts smallint not null default 0,
  -- O texto que ele viu.
  body text,
  -- O resultado passou por conteúdo externo.
  external boolean not null default false,
  settled_at timestamptz,
  -- A conversa onde ficou. Nula se não havia nenhuma.
  session_key text,
  -- A resposta em que o modelo soube deste aviso.
  told_run text,
  unique (agenda_id, due_at)
);
create index on memory.notices (due_at) where settled_at is null;
create index on memory.notices (settled_at) where told_run is null;

-- Dias em que já se fez o resumo da manhã.
create table memory.briefings (
  day date primary key,
  run_id text not null
);
