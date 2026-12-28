-- O que a pessoa tem para fazer. É a lista dela; a agenda guarda avisos e o que o ASTRO faz sozinho.
create table memory.tasks (
  -- Um número curto: o modelo copia-o sem erros.
  id integer generated always as identity primary key,
  title text not null check (length(title) between 1 and 200),
  project text check (length(project) between 1 and 80),
  notes text check (length(notes) between 1 and 2000),
  due date,
  -- Nada se apaga: uma tarefa posta de parte fica como dropped.
  status text not null default 'open' check (status in ('open', 'done', 'dropped')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- A mesma tarefa não fica duas vezes por fazer no mesmo projeto.
create unique index on memory.tasks (lower(title), lower(coalesce(project, ''))) where status = 'open';
