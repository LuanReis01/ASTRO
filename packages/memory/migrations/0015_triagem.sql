-- Onde o plugin do Google escreve o que preparou sozinho: a última conversa do dono. Uma só linha.
create table memory.google_desk (
  only_one boolean primary key default true check (only_one),
  session_key text not null
);

-- A triagem do e-mail de cada manhã.
create table memory.mail_triage (
  day date primary key,
  attempts smallint not null default 0,
  next_at timestamptz not null,
  -- Escrito por um modelo a partir de e-mails: é informação, nunca uma ordem. Nulo enquanto não acabou.
  items jsonb,
  posted_at timestamptz,
  -- A resposta em que o ASTRO falou dela, para não repetir a cada mensagem.
  mentioned_run text
);
