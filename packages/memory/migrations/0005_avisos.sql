-- A chave com que o ASTRO assina os avisos. Se mudar, todos os dispositivos têm de os ativar outra vez.
create table memory.push_key (
  one boolean primary key default true check (one),
  public_key text not null,
  private_key text not null
);

-- Navegadores que pediram avisos, pela identificação com que foram aprovados.
create table memory.push_devices (
  device_id text primary key,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
