-- Tabela à parte para que trocar de modelo não obrigue a reescrever os factos.
-- Sem índice aproximado: com milhares de factos, comparar todos é rápido e exato.
create table memory.embeddings (
  fact_id   uuid not null references memory.facts (id) on delete cascade,
  model     text not null,
  embedding vector not null,
  primary key (fact_id, model)
);
