-- Os aparelhos de casa que o ASTRO já conhece, para saber quando aparece um novo. Só a identificação, sem nome nem estado.
create table memory.home_devices (
  -- A conta e a identificação do aparelho nela: fica igual quando se religa a conta ou se muda o nome.
  key text primary key,
  seen_at timestamptz not null default now()
);
