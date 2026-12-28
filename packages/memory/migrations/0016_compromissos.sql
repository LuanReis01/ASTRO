-- Os compromissos de que já se avisou, para não repetir. Um que mude de hora volta a avisar.
create table memory.event_briefs (
  event_id text not null check (length(event_id) <= 1100),
  starts_at timestamptz not null,
  claimed_at timestamptz not null default now(),
  primary key (event_id, starts_at)
);
