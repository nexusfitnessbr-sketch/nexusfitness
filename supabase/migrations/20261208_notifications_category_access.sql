-- NEXUSFIT: Central de Notificações + Acesso Manual por Categoria + Logs de Auditoria
-- Inclui Row Level Security (RLS) estrito por usuário, categoria ativa e acesso VIP.

-- 1. Acessos manuais por categoria (Cortesia, Parceria, Convite, Bonificação, Liberação Especial)
create table if not exists public.category_manual_access (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  user_email text not null default '',
  user_name text not null default 'Usuário NEXUSFIT',
  category text not null check (category in ('treinamento', 'nutricao', 'marketing')),
  grant_type text not null check (
    grant_type in ('cortesia', 'parceria', 'convite', 'bonificacao', 'especial')
  ),
  reason text not null,
  granted_by_uid text not null,
  granted_by_email text not null,
  granted_by_name text not null default 'Responsável NEXUSFIT',
  active boolean not null default true,
  granted_at timestamptz not null default now(),
  expires_at timestamptz null,
  revoked_at timestamptz null,
  revoked_by_email text null,
  revocation_reason text null,
  updated_at timestamptz not null default now()
);

create unique index if not exists category_manual_access_active_unique_idx
  on public.category_manual_access (user_id, category)
  where active = true;

create index if not exists category_manual_access_category_idx
  on public.category_manual_access (category, active, updated_at desc);

create index if not exists category_manual_access_user_idx
  on public.category_manual_access (user_id, active);

alter table public.category_manual_access enable row level security;

drop policy if exists category_manual_access_select_own on public.category_manual_access;
create policy category_manual_access_select_own on public.category_manual_access
  for select
  using (auth.uid()::text = user_id);

-- 2. Log imutável de auditoria para concessões, atualizações e revogações de acesso manual
create table if not exists public.category_access_logs (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  user_email text not null default '',
  user_name text not null default 'Usuário NEXUSFIT',
  category text not null check (category in ('treinamento', 'nutricao', 'marketing')),
  action text not null check (action in ('grant', 'update', 'revoke', 'expire')),
  grant_type text null check (
    grant_type is null or grant_type in ('cortesia', 'parceria', 'convite', 'bonificacao', 'especial')
  ),
  reason text null,
  actor_uid text not null,
  actor_email text not null,
  actor_name text not null default 'Responsável NEXUSFIT',
  expires_at timestamptz null,
  created_at timestamptz not null default now()
);

create index if not exists category_access_logs_category_idx
  on public.category_access_logs (category, created_at desc);

create index if not exists category_access_logs_user_idx
  on public.category_access_logs (user_id, created_at desc);

alter table public.category_access_logs enable row level security;

drop policy if exists category_access_logs_select_own on public.category_access_logs;
create policy category_access_logs_select_own on public.category_access_logs
  for select
  using (auth.uid()::text = user_id);

-- 3. Notificações da plataforma (gerais, por categoria e individuais/privadas)
create table if not exists public.platform_notifications (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('general', 'category', 'private')),
  category text null check (
    category is null or category in ('treinamento', 'nutricao', 'marketing')
  ),
  recipient_uid text null,
  recipient_email text null,
  recipient_name text null,
  title text not null,
  message text not null,
  link_route text null,
  link_label text null,
  sender_uid text not null,
  sender_email text not null,
  sender_name text not null default 'Equipe NEXUSFIT',
  created_at timestamptz not null default now()
);

create index if not exists platform_notifications_scope_idx
  on public.platform_notifications (scope, category, created_at desc);

create index if not exists platform_notifications_recipient_idx
  on public.platform_notifications (recipient_uid, created_at desc);

alter table public.platform_notifications enable row level security;

drop policy if exists platform_notifications_select_eligible on public.platform_notifications;
create policy platform_notifications_select_eligible on public.platform_notifications
  for select
  using (
    scope = 'general'
    or (scope = 'private' and auth.uid()::text = recipient_uid)
    or (
      scope = 'category'
      and category is not null
      and (
        -- Compra ativa da categoria
        exists (
          select 1 from public.orders o
          where o.user_id = auth.uid()::text
            and o.area = platform_notifications.category
            and upper(o.status) in ('PAID', 'CONFIRMED', 'RECEIVED', 'ACTIVE')
            and (o.expires_at is null or o.expires_at > now())
        )
        -- Assinatura ativa da categoria
        or exists (
          select 1 from public.subscriptions s
          where s.user_id = auth.uid()::text
            and s.area = platform_notifications.category
            and upper(s.status) in ('PAID', 'CONFIRMED', 'RECEIVED', 'ACTIVE')
            and (s.expires_at is null or s.expires_at > now())
        )
        -- Acesso manual ativo e não expirado na categoria
        or exists (
          select 1 from public.category_manual_access m
          where m.user_id = auth.uid()::text
            and m.category = platform_notifications.category
            and m.active = true
            and (m.expires_at is null or m.expires_at > now())
        )
        -- Acesso VIP ativo (concedido pelo admin) cobrindo todas ou esta categoria
        or exists (
          select 1 from public.user_vip_access v
          where v.user_id = auth.uid()::text
            and v.active = true
            and (v.expires_at is null or v.expires_at > now())
            and (v.all_areas = true or platform_notifications.category = any(v.areas))
        )
        -- Plano Nexus VIP comprado e ativo
        or exists (
          select 1 from public.orders vo
          where vo.user_id = auth.uid()::text
            and vo.area = 'vip'
            and upper(vo.status) in ('PAID', 'CONFIRMED', 'RECEIVED', 'ACTIVE')
            and (vo.expires_at is null or vo.expires_at > now())
        )
      )
    )
  );

-- 4. Controle de leitura das notificações por usuário
create table if not exists public.notification_reads (
  notification_id uuid not null references public.platform_notifications(id) on delete cascade,
  user_id text not null,
  read_at timestamptz not null default now(),
  primary key (notification_id, user_id)
);

create index if not exists notification_reads_user_idx
  on public.notification_reads (user_id, read_at desc);

alter table public.notification_reads enable row level security;

drop policy if exists notification_reads_select_own on public.notification_reads;
create policy notification_reads_select_own on public.notification_reads
  for select
  using (auth.uid()::text = user_id);

drop policy if exists notification_reads_insert_own on public.notification_reads;
create policy notification_reads_insert_own on public.notification_reads
  for insert
  with check (auth.uid()::text = user_id);

drop policy if exists notification_reads_delete_own on public.notification_reads;
create policy notification_reads_delete_own on public.notification_reads
  for delete
  using (auth.uid()::text = user_id);
