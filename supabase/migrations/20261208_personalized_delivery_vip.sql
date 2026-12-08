-- NEXUSFIT: Envio personalizado de treinos e nutrição + Diretório de usuários + Plano Nexus VIP (R$ 300 em até 12x)
-- Inclui Row Level Security (RLS) estrito por destinatário.

-- 1. Diretório de usuários cadastrados no Supabase (para filtro e busca por nome/e-mail)
create table if not exists public.platform_users (
  uid text primary key,
  email text not null,
  display_name text not null,
  photo_url text null,
  role text not null default 'member' check (role in ('member', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists platform_users_email_idx on public.platform_users (lower(email));
create index if not exists platform_users_name_idx on public.platform_users (lower(display_name));

alter table public.platform_users enable row level security;

drop policy if exists platform_users_select_own on public.platform_users;
create policy platform_users_select_own on public.platform_users
  for select
  using (auth.uid()::text = uid);

drop policy if exists platform_users_update_avatar_own on public.platform_users;
create policy platform_users_update_avatar_own on public.platform_users
  for update
  using (auth.uid()::text = uid)
  with check (auth.uid()::text = uid);

-- 2. Fichas de treino personalizadas (envio individual ou em lote para múltiplos alunos)
create table if not exists public.training_deliveries (
  id uuid primary key default gen_random_uuid(),
  sender_uid text not null,
  sender_email text not null,
  sender_name text not null,
  recipient_uid text not null,
  recipient_email text not null default '',
  recipient_name text not null,
  title text not null,
  objective text not null,
  split_label text not null,
  weekly_frequency text not null,
  exercises_text text not null,
  professional_notes text null,
  status text not null default 'active' check (status in ('active', 'archived')),
  sent_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists training_deliveries_recipient_idx
  on public.training_deliveries (recipient_uid, updated_at desc);
create index if not exists training_deliveries_sender_idx
  on public.training_deliveries (sender_uid, sent_at desc);

alter table public.training_deliveries enable row level security;

drop policy if exists training_deliveries_select_recipient on public.training_deliveries;
create policy training_deliveries_select_recipient on public.training_deliveries
  for select
  using (auth.uid()::text = recipient_uid);

-- 3. Conteúdos, planos e orientações nutricionais personalizados
create table if not exists public.nutrition_deliveries (
  id uuid primary key default gen_random_uuid(),
  sender_uid text not null,
  sender_email text not null,
  sender_name text not null,
  recipient_uid text not null,
  recipient_email text not null default '',
  recipient_name text not null,
  content_type text not null default 'plano_alimentar'
    check (content_type in ('plano_alimentar', 'orientacao', 'material')),
  title text not null,
  calories_target integer not null default 2000,
  protein_grams integer not null default 150,
  carbs_grams integer not null default 200,
  fats_grams integer not null default 60,
  hydration_liters numeric(4, 1) not null default 3.0,
  meals_text text not null,
  guidelines_text text null,
  supplements_text text null,
  professional_notes text null,
  status text not null default 'active' check (status in ('active', 'archived')),
  sent_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists nutrition_deliveries_recipient_idx
  on public.nutrition_deliveries (recipient_uid, updated_at desc);
create index if not exists nutrition_deliveries_sender_idx
  on public.nutrition_deliveries (sender_uid, sent_at desc);

alter table public.nutrition_deliveries enable row level security;

drop policy if exists nutrition_deliveries_select_recipient on public.nutrition_deliveries;
create policy nutrition_deliveries_select_recipient on public.nutrition_deliveries
  for select
  using (auth.uid()::text = recipient_uid);

-- 4. Suporte ao Plano Nexus VIP (R$ 300,00 em até 12x) em products e orders
do $$
declare
  c_name text;
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'products') then
    alter table public.products
      add column if not exists max_installments integer not null default 1,
      add column if not exists access_type text not null default 'one_time',
      add column if not exists duration_days integer null;

    for c_name in
      select conname
      from pg_constraint
      where conrelid = 'public.products'::regclass
        and contype = 'c'
        and pg_get_constraintdef(oid) ilike '%area%'
    loop
      execute format('alter table public.products drop constraint if exists %I', c_name);
    end loop;

    alter table public.products
      add constraint products_area_check
      check (area in ('treinamento', 'nutricao', 'marketing', 'vip'));

    if not exists (
      select 1 from public.products where area = 'vip'
    ) then
      insert into public.products (
        id, area, owner_uid, owner_email, name, description, price,
        billing_type, active, max_installments, access_type, duration_days
      )
      values (
        '00000000-0000-4000-8000-000000000300'::uuid,
        'vip',
        'system-nexusfit',
        'nexusfitnessbr@gmail.com',
        'Plano Nexus VIP',
        'Acesso completo a todas as categorias (Treinamento, Nutrição e Digital Fitness) + Selo VIP exclusivo na Comunidade.',
        300.00,
        'BOTH',
        true,
        12,
        'vip',
        365
      )
      on conflict (id) do update
      set
        name = excluded.name,
        description = excluded.description,
        price = excluded.price,
        billing_type = excluded.billing_type,
        max_installments = excluded.max_installments,
        access_type = excluded.access_type,
        active = true;
    end if;
  end if;

  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'orders') then
    alter table public.orders
      add column if not exists installment_count integer not null default 1,
      add column if not exists access_type text not null default 'one_time',
      add column if not exists expires_at timestamptz null;

    for c_name in
      select conname
      from pg_constraint
      where conrelid = 'public.orders'::regclass
        and contype = 'c'
        and pg_get_constraintdef(oid) ilike '%area%'
    loop
      execute format('alter table public.orders drop constraint if exists %I', c_name);
    end loop;

    alter table public.orders
      add constraint orders_area_check
      check (area in ('treinamento', 'nutricao', 'marketing', 'vip'));
  end if;
end $$;
