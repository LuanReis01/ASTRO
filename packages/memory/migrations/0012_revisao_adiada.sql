-- Uma revisão que falhe guarda as mensagens para mais tarde, em vez de as perder.
alter table memory.heard
  add column tries int not null default 0,
  add column retry_at timestamptz not null default now();
