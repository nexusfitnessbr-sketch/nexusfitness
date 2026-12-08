-- NEXUSFIT: Painel do usuário, assinaturas, expiração e controle VIP com RLS por usuário.
-- Executar no SQL Editor do projeto Supabase quando desejar habilitar
-- assinaturas recorrentes e espelhamento VIP direto no Postgres.

-- 1. Colunas opcionais em products e orders (não quebram instalações existentes)
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'products') then
    alter table public.products
      add column if not exists access_type text not null default 'one_time',
      add column if not exists duration_days integer null;
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'orders') then
    alter table public.orders
      add column if not exists access_type text not null default 'one_time',
      add column if not exists expires_at timestamptz null;

    alter table public.orders enable row level security;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public' and tablename = 'orders' and policyname = 'orders_select_own'
    ) then
      create policy orders_select_own on public.orders
        for select
        using (auth.uid()::text = user_id);
    end if;
  end if;
end $$;

-- 2. Assinaturas recorrentes dos usuários
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  product_id uuid null,
  area text not null check (area in ('treinamento', 'nutricao', 'marketing')),
  product_name text not null,
  amount numeric(10, 2) not null check (amount >= 0),
  billing_type text not null default 'SUBSCRIPTION',
  status text not null default 'ACTIVE',
  started_at timestamptz not null default now(),
  expires_at timestamptz null,
  canceled_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists subscriptions_user_id_idx on public.subscriptions (user_id);

alter table public.subscriptions enable row level security;

drop policy if exists subscriptions_select_own on public.subscriptions;
create policy subscriptions_select_own on public.subscriptions
  for select
  using (auth.uid()::text = user_id);

-- 3. Acesso VIP controlado exclusivamente pelo administrador
create table if not exists public.user_vip_access (
  user_id text primary key,
  active boolean not null default false,
  all_areas boolean not null default true,
  areas text[] not null default array['treinamento', 'nutricao', 'marketing']::text[],
  granted_by text not null,
  note text null,
  expires_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.user_vip_access enable row level security;

drop policy if exists user_vip_access_select_own on public.user_vip_access;
create policy user_vip_access_select_own on public.user_vip_access
  for select
  using (auth.uid()::text = user_id);
