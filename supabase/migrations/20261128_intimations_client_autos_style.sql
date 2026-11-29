-- Intimações pela OAB (DJEN) com prazo calculado, leitura dos autos e estilo do escritório.

-- OABs que o usuário acompanha (até 5: o próprio advogado e colegas do escritório).
create table if not exists public.lawyer_oabs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  uf text not null check (uf ~ '^[A-Z]{2}$'),
  number text not null check (number ~ '^[0-9]{1,8}$'),
  label text check (label is null or char_length(label) <= 80),
  created_at timestamptz not null default now(),
  initialized_at timestamptz,
  last_checked_at timestamptz,
  last_error text,
  unique (user_id, uf, number)
);
alter table public.lawyer_oabs enable row level security;

create or replace function public.lawyer_oabs_count(uid uuid)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::integer from public.lawyer_oabs where user_id = uid
$$;
revoke all on function public.lawyer_oabs_count(uuid) from public, anon;
grant execute on function public.lawyer_oabs_count(uuid) to authenticated;

drop policy if exists lawyer_oabs_select on public.lawyer_oabs;
create policy lawyer_oabs_select on public.lawyer_oabs for select to authenticated using (user_id = auth.uid());
drop policy if exists lawyer_oabs_insert on public.lawyer_oabs;
create policy lawyer_oabs_insert on public.lawyer_oabs for insert to authenticated
  with check (user_id = auth.uid() and public.lawyer_oabs_count(auth.uid()) < 5);
drop policy if exists lawyer_oabs_delete on public.lawyer_oabs;
create policy lawyer_oabs_delete on public.lawyer_oabs for delete to authenticated using (user_id = auth.uid());
revoke all on public.lawyer_oabs from anon, authenticated;
grant select, delete on public.lawyer_oabs to authenticated;
grant insert (user_id, uf, number, label) on public.lawyer_oabs to authenticated;

-- Intimações encontradas no DJEN em nome das OABs acompanhadas.
create table if not exists public.oab_intimations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  oab_id uuid references public.lawyer_oabs(id) on delete set null,
  djen_id text not null,
  process_number text,
  case_id uuid references public.legal_cases(id) on delete set null,
  court text,
  judging_body text,
  class_name text,
  document_type text,
  kind text,
  available_date date,
  text_excerpt text,
  link text,
  deadline jsonb,
  due_date date,
  status text not null default 'open' check (status in ('open', 'done', 'dismissed')),
  done_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, djen_id)
);
create index if not exists oab_intimations_user_due_idx on public.oab_intimations (user_id, status, due_date);
create index if not exists oab_intimations_user_created_idx on public.oab_intimations (user_id, created_at desc);
alter table public.oab_intimations enable row level security;
drop policy if exists oab_intimations_select on public.oab_intimations;
create policy oab_intimations_select on public.oab_intimations for select to authenticated using (user_id = auth.uid());
drop policy if exists oab_intimations_update on public.oab_intimations;
create policy oab_intimations_update on public.oab_intimations for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.oab_intimations from anon, authenticated;
grant select on public.oab_intimations to authenticated;
grant update (status, done_at, case_id) on public.oab_intimations to authenticated;

-- Leitura dos autos: só o resultado da análise (o texto do PDF não é guardado).
create table if not exists public.case_file_analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  case_id uuid references public.legal_cases(id) on delete set null,
  file_name text,
  pages integer,
  chars integer,
  side text check (side is null or side in ('autor', 'reu')),
  result jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists case_file_analyses_user_idx on public.case_file_analyses (user_id, created_at desc);
alter table public.case_file_analyses enable row level security;
drop policy if exists case_file_analyses_select on public.case_file_analyses;
create policy case_file_analyses_select on public.case_file_analyses for select to authenticated using (user_id = auth.uid());
drop policy if exists case_file_analyses_delete on public.case_file_analyses;
create policy case_file_analyses_delete on public.case_file_analyses for delete to authenticated using (user_id = auth.uid());
revoke all on public.case_file_analyses from anon, authenticated;
grant select, delete on public.case_file_analyses to authenticated;

-- Estilo do escritório: perfil extraído das peças enviadas (as peças não são guardadas).
create table if not exists public.office_style_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  profile jsonb not null,
  sample_names text[] not null default '{}',
  samples_count integer not null default 0,
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.office_style_profiles enable row level security;
drop policy if exists office_style_profiles_select on public.office_style_profiles;
create policy office_style_profiles_select on public.office_style_profiles for select to authenticated using (user_id = auth.uid());
drop policy if exists office_style_profiles_update on public.office_style_profiles;
create policy office_style_profiles_update on public.office_style_profiles for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists office_style_profiles_delete on public.office_style_profiles;
create policy office_style_profiles_delete on public.office_style_profiles for delete to authenticated using (user_id = auth.uid());
revoke all on public.office_style_profiles from anon, authenticated;
grant select, delete on public.office_style_profiles to authenticated;
grant update (enabled) on public.office_style_profiles to authenticated;
