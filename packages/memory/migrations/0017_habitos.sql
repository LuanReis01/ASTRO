-- Pedidos curtos do dono, para o ASTRO notar os que se repetem. Apagam-se ao fim de quatro semanas.
create table memory.requests (
  id bigint generated always as identity primary key,
  key text not null,
  message text not null check (length(message) <= 200),
  said_at timestamptz not null
);
create index requests_said_at on memory.requests (said_at);

-- O que já se propôs, para nunca insistir. A chave é um resumo que não deixa ler o pedido.
create table memory.habit_offers (
  key text primary key,
  offered_at timestamptz not null,
  -- A resposta em que se propôs: o OpenClaw pode preparar a mesma resposta mais do que uma vez.
  run_id text not null
);
