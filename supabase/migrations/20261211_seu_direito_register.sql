-- "Seu Direito by NexJud" — cadastro pós-limite + detalhe do consentimento.
-- Complementa 20261210_seu_direito.sql (ainda não aplicada em produção).
-- Fase 1: leads e cadastros são nossos (triagem interna, sem repasse externo).
-- RLS ligado e sem policies: só a Edge Function (service role) lê e grava,
-- mesmo padrão das tabelas anteriores.

-- Quem se cadastrou (ação `register`, nome + e-mail) passa a ter 6 perguntas
-- por dia em vez de 3. Um registro por anonymous_id (upsert por conflito).
create table if not exists public.seu_direito_registrations (
  id uuid primary key default gen_random_uuid(),
  anonymous_id text not null unique,
  name text not null,
  email text not null,
  consent boolean not null default false,
  consent_detail jsonb not null default '{}'::jsonb,
  source_channel text not null default 'web',
  created_at timestamptz not null default now()
);

create index if not exists seu_direito_registrations_anon_idx
  on public.seu_direito_registrations (anonymous_id);

alter table public.seu_direito_registrations enable row level security;

-- Detalhe do consentimento no lead: a web/app enviam booleano (consent=true)
-- e o WhatsApp envia objeto {granted, method, text, at}. A coluna `consent`
-- (boolean) continua valendo; o objeto vai aqui, para auditoria LGPD.
alter table public.seu_direito_leads
  add column if not exists consent_detail jsonb not null default '{}'::jsonb;
