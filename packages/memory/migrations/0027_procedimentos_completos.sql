-- Um procedimento deixa de ser só passos: o que é preciso saber, como se vê que ficou bem feito, e exemplos.
alter table memory.procedures
  add column knowledge text not null default '' check (length(knowledge) <= 4000),
  add column quality text not null default '' check (length(quality) <= 1000),
  add column examples text not null default '' check (length(examples) <= 3000);
