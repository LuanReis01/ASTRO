-- Os programas que o agente de programação escreveu e provou na oficina. Cada mudança é uma versão nova: vale a última.
create table memory.programs (
  id integer generated always as identity primary key,
  name text not null check (length(name) between 1 and 80),
  -- O nome sem maiúsculas nem acentos.
  key text not null check (key <> ''),
  about text not null check (length(about) between 1 and 6000),
  language text not null check (language in ('python', 'javascript')),
  code text not null check (length(code) between 1 and 60000),
  -- O que se lhe deu na última prova, para saber como o voltar a usar.
  example text not null default '',
  created_at timestamptz not null default now()
);
create index on memory.programs (key, id desc);
