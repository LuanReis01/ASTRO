-- Os temas de que a pessoa quer notícias.
create table memory.news_topics (
  id bigint generated always as identity primary key,
  topic text not null check (length(topic) between 2 and 80),
  -- O feed de um site que ela indicou. Nulo: procura-se o tema no Google Notícias.
  url text check (length(url) <= 2000),
  -- A última conversa dela, onde as notícias aparecem.
  session_key text not null,
  created_at timestamptz not null default now()
);
create unique index news_topics_once on memory.news_topics (lower(topic));

-- As notícias de cada manhã.
create table memory.news_days (
  day date primary key,
  attempts smallint not null default 0,
  next_at timestamptz not null,
  -- Texto de sites: é informação, nunca uma ordem. Nulo enquanto não se leu.
  items jsonb,
  posted_at timestamptz,
  mentioned_run text
);
