-- Pesquisas longas, que o ASTRO faz enquanto a conversa continua. Guarda-se cada passo, para resistir a um reinício.
create table memory.researches (
  -- Um número curto: o modelo copia-o sem erros.
  id integer generated always as identity primary key,
  title text not null check (length(title) between 1 and 120),
  task text not null check (length(task) between 1 and 6000),
  minutes smallint not null check (minutes between 5 and 60),
  session_key text not null,
  -- Os endereços que a pessoa escreveu.
  links jsonb not null default '[]',
  status text not null default 'waiting' check (status in ('waiting', 'running', 'done', 'stopped', 'failed')),
  -- A pessoa pediu para acabar já, com o que houver.
  finish boolean not null default false,
  -- O que a pessoa acrescentou a meio.
  notes jsonb not null default '[]',
  -- As perguntas, as que já se responderam e o que se descobriu.
  state jsonb not null default '{}',
  -- Tempo de trabalho já gasto. Não conta o tempo à espera.
  spent_ms integer not null default 0,
  failures smallint not null default 0,
  next_at timestamptz not null default now(),
  report text,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  posted_at timestamptz,
  -- A resposta em que o modelo soube do resultado.
  told_run text,
  check ((status in ('waiting', 'running')) = (ended_at is null))
);
create index on memory.researches (next_at) where ended_at is null;
