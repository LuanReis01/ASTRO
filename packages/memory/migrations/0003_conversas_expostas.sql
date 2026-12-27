-- Conversas que já leram conteúdo externo. Nelas, o agente pode estar a ser manipulado.
create table memory.exposed_sessions (
  session_id text primary key,
  exposed_at timestamptz not null default now()
);
