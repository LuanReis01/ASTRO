-- A mesma fila passa a levar trabalhos com vários agentes, e não só pesquisas.
alter table memory.researches
  add column kind text not null default 'research' check (kind in ('research', 'work')),
  -- Como se sabe que o trabalho está feito. Vazio: decide quem o planeia.
  add column done_when text not null default '' check (length(done_when) <= 1000),
  -- Os documentos que os agentes podem ler, da conversa onde se pediu.
  add column documents jsonb not null default '[]',
  -- A pessoa pôs em pausa: não avança até ela dizer.
  add column held boolean not null default false,
  -- O que se decidiu e fez, por ordem, para a pessoa poder ver.
  add column log jsonb not null default '[]';
