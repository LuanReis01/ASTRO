-- Uma melhoria pode ficar feita, ou posta de parte por quem a construiria, sem o dono a decidir aqui.
alter table memory.improvements
  drop constraint improvements_status_check,
  add constraint improvements_status_check check (status in ('proposed', 'approved', 'rejected', 'done')),
  -- Pedida pelo dono, e não encontrada na Internet. As palavras dele ficam em adjustments.
  add column asked boolean not null default false,
  -- Como acabou, dito ao dono.
  add column outcome text,
  add column outcome_told_at timestamptz;
