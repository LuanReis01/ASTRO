-- O que a pessoa escreveu desde a última revisão. Apaga-se assim que é revisto.
create table memory.heard (
  id bigint generated always as identity primary key,
  session_id text not null,
  message text not null,
  said_at timestamptz not null default now()
);

-- Quantas revisões houve em cada dia, para não gastar o limite dos modelos.
create table memory.reviews (
  day date primary key,
  done int not null
);
