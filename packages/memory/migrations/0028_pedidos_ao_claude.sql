-- O que o dono pede e o ASTRO ainda não sabe fazer segue sozinho para quem o constrói.
alter table memory.improvements
  -- Seguiu sem cartão, porque foi ele que a pediu por palavras suas. Serve para contar quantas por dia.
  add column alone boolean not null default false,
  -- Em quantas mensagens ainda se lembra ao modelo que ficou pronta, para cumprir o que ele tinha pedido.
  add column offers smallint not null default 0;
