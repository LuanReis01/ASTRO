-- O que se pede em voz alta e demora passa a fazer-se na mesma fila, enquanto a conversa continua.
alter table memory.researches drop constraint researches_kind_check;
alter table memory.researches add constraint researches_kind_check check (kind in ('research', 'work', 'errand'));
