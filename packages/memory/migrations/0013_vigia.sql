-- A cidade da pessoa, para o resumo da manhã e os avisos do tempo. No máximo uma linha.
create table memory.weather_home (
  only_one boolean primary key default true check (only_one),
  name text not null check (length(name) between 1 and 200),
  latitude double precision not null,
  longitude double precision not null,
  zone text not null,
  alerts boolean not null default true,
  -- Quando se avisou pela última vez, por tipo de aviso.
  told jsonb not null default '{}'
);

-- Páginas que o ASTRO consulta sozinho até acontecer o que a pessoa espera.
create table memory.watches (
  id uuid primary key default gen_random_uuid(),
  label text not null check (length(label) between 1 and 200),
  url text not null check (length(url) <= 2000),
  wanted text not null check (wanted in ('price_below', 'in_stock', 'text_appears')),
  price numeric check ((wanted = 'price_below') = (price is not null)),
  currency text,
  phrase text check ((wanted = 'text_appears') = (phrase is not null)),
  session_key text not null,
  created_at timestamptz not null default now(),
  -- A próxima consulta. Nula quando a vigia terminou.
  next_at timestamptz,
  -- O último preço que se leu.
  last_price numeric,
  read_at timestamptz,
  -- Desde quando não se consegue ler a página.
  failing_since timestamptz,
  ended text check (ended in ('hit', 'expired', 'unreadable', 'removed')),
  ended_at timestamptz,
  told_at timestamptz,
  check ((ended is null) = (next_at is not null)),
  check ((ended is null) = (ended_at is null))
);
create index on memory.watches (next_at) where next_at is not null;
