-- A entrega de uma melhoria aprovada à tarefa do Claude na nuvem, que escreve o código.
create table memory.improvement_handoffs (
  number integer primary key references memory.improvements on delete cascade,
  -- waiting: volta a tentar em next_at. sending: o pedido está a caminho. failed: só volta a tentar se o dono aprovar outra vez.
  state text not null check (state in ('waiting', 'sending', 'sent', 'failed')),
  attempts smallint not null default 1,
  next_at timestamptz not null,
  -- Onde o dono acompanha o trabalho.
  url text,
  -- Porque falhou.
  note text,
  told_at timestamptz,
  check ((state = 'sent') = (url is not null))
);
