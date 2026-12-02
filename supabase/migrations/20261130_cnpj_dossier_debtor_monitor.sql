-- "Antes de processar, veja se a empresa paga" (dossiê de CNPJ) e monitoramento de devedores.
-- A fonte de dados fica atrás de _shared/companyRisk.ts (hoje Escavador; pode virar Predictus).

-- Cache do dossiê por CNPJ (dados públicos, compartilhado entre usuários por 30 dias).
-- Só as Edge Functions (service role) leem e escrevem.
create table if not exists public.cnpj_dossier_cache (
  cnpj text primary key check (cnpj ~ '^[0-9]{14}$'),
  provider text not null,
  dossier jsonb not null,
  credits_cents integer not null default 0,
  fetched_at timestamptz not null default now()
);
alter table public.cnpj_dossier_cache enable row level security;
revoke all on public.cnpj_dossier_cache from anon, authenticated;

-- Histórico de dossiês do usuário (o que ele consultou; conta para o limite do mês).
create table if not exists public.cnpj_dossier_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  cnpj text not null check (cnpj ~ '^[0-9]{14}$'),
  company_name text,
  risk_level text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, cnpj)
);
create index if not exists cnpj_dossier_requests_user_idx on public.cnpj_dossier_requests (user_id, updated_at desc);
alter table public.cnpj_dossier_requests enable row level security;
drop policy if exists cnpj_dossier_requests_select on public.cnpj_dossier_requests;
create policy cnpj_dossier_requests_select on public.cnpj_dossier_requests for select to authenticated using (user_id = auth.uid());
drop policy if exists cnpj_dossier_requests_delete on public.cnpj_dossier_requests;
create policy cnpj_dossier_requests_delete on public.cnpj_dossier_requests for delete to authenticated using (user_id = auth.uid());
revoke all on public.cnpj_dossier_requests from anon, authenticated;
grant select, delete on public.cnpj_dossier_requests to authenticated;

-- Um monitoramento no provedor por CNPJ, compartilhado por todos os usuários que acompanham o devedor.
create table if not exists public.debtor_provider_monitors (
  cnpj text primary key check (cnpj ~ '^[0-9]{14}$'),
  provider text not null,
  external_id text,
  status text not null default 'pending' check (status in ('pending', 'active', 'failed', 'removed')),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists debtor_provider_monitors_external_idx on public.debtor_provider_monitors (provider, external_id);
alter table public.debtor_provider_monitors enable row level security;
revoke all on public.debtor_provider_monitors from anon, authenticated;

-- Devedores que cada usuário acompanha. A inclusão passa pela Edge Function debtor-monitor (limite e provedor).
create table if not exists public.monitored_debtors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  cnpj text not null check (cnpj ~ '^[0-9]{14}$'),
  company_name text,
  label text check (label is null or char_length(label) <= 120),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  last_event_at timestamptz,
  unique (user_id, cnpj)
);
create index if not exists monitored_debtors_cnpj_idx on public.monitored_debtors (cnpj) where active;
alter table public.monitored_debtors enable row level security;
drop policy if exists monitored_debtors_select on public.monitored_debtors;
create policy monitored_debtors_select on public.monitored_debtors for select to authenticated using (user_id = auth.uid());
drop policy if exists monitored_debtors_update on public.monitored_debtors;
create policy monitored_debtors_update on public.monitored_debtors for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.monitored_debtors from anon, authenticated;
grant select on public.monitored_debtors to authenticated;
grant update (label) on public.monitored_debtors to authenticated;

-- Fatos novos encontrados para um CNPJ (novo processo, execução fiscal, recuperação judicial...).
create table if not exists public.debtor_events (
  id uuid primary key default gen_random_uuid(),
  cnpj text not null check (cnpj ~ '^[0-9]{14}$'),
  process_number text not null,
  kind text not null,
  polo text,
  court text,
  class_name text,
  claim_value numeric,
  started_at date,
  link text,
  source text not null,
  created_at timestamptz not null default now(),
  unique (cnpj, process_number)
);
create index if not exists debtor_events_cnpj_idx on public.debtor_events (cnpj, created_at desc);
alter table public.debtor_events enable row level security;
drop policy if exists debtor_events_select on public.debtor_events;
create policy debtor_events_select on public.debtor_events for select to authenticated using (
  exists (select 1 from public.monitored_debtors d where d.cnpj = debtor_events.cnpj and d.user_id = auth.uid())
);
revoke all on public.debtor_events from anon, authenticated;
grant select on public.debtor_events to authenticated;
