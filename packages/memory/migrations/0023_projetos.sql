-- Os projetos da pessoa: o objetivo, o prazo e o que se foi fazendo. As tarefas de cada um ligam-se pelo nome, em memory.tasks.
create table memory.projects (
  id integer generated always as identity primary key,
  name text not null check (length(name) between 1 and 80),
  -- O nome sem maiúsculas nem acentos: dois projetos não se distinguem por isso.
  key text not null unique check (key <> ''),
  goal text check (length(goal) between 1 and 1000),
  due date,
  -- Nada se apaga: um projeto posto de parte fica como dropped.
  status text not null default 'active' check (status in ('active', 'paused', 'done', 'dropped')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- O diário: onde ficou, o que se decidiu, o que o prende.
create table memory.project_notes (
  id integer generated always as identity primary key,
  project_id integer not null references memory.projects on delete cascade,
  content text not null check (length(content) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index on memory.project_notes (project_id, id desc);
