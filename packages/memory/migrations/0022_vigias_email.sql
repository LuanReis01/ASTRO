-- E-mails que a pessoa pediu para saber logo que cheguem.
create table memory.mail_watches (
  id bigint generated always as identity primary key,
  -- Um nome ou um endereço, e palavras do assunto. Pelo menos um dos dois.
  sender text check (length(sender) between 2 and 80),
  about text check (length(about) between 2 and 80),
  -- Falso: acaba com o primeiro e-mail.
  always boolean not null,
  created_at timestamptz not null default now(),
  -- Até onde já se procurou.
  checked_at timestamptz not null default now(),
  -- Nulo enquanto está ativa.
  ended_at timestamptz,
  check (sender is not null or about is not null)
);
create unique index mail_watches_once on memory.mail_watches (lower(coalesce(sender, '')), lower(coalesce(about, ''))) where ended_at is null;

-- Os e-mails de que já se avisou. Só o id: o que eles dizem não se guarda.
create table memory.mail_watch_told (
  watch_id bigint not null references memory.mail_watches on delete cascade,
  mail_id text not null check (length(mail_id) <= 32),
  told_at timestamptz not null default now(),
  primary key (watch_id, mail_id)
);
