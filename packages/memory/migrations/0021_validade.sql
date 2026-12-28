-- Último dia em que o facto vale. Nulo: sem fim. Depois dele o facto fica marcado como passado, e nunca se apaga sozinho.
alter table memory.facts add column valid_until date;
