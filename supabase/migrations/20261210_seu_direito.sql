-- "Seu Direito by NexJud" — IA jurídica gratuita (v1, 2026-12-10).
-- Fase 1: leads nossos (Alternative Ventures, triagem interna, sem repasse
-- externo). Fase 2: rodízio entre assinantes do NexJud por região e
-- especialidade — os campos routing_mode / region / specialty /
-- assignee_lawyer_id / round_robin_seq já existem para isso.
-- RLS ligado e sem policies: só a Edge Function (service role) lê e grava,
-- mesmo padrão de public_process_lookups.

-- Perguntas do piloto, para auditoria (100 perguntas, 0 citação inventada).
-- A pergunta em texto só é guardada quando respondida; pergunta sensível
-- (criminal / violência doméstica / urgência) ou com CNJ guarda só o hash,
-- nunca o texto. Nenhum dado de contato vive aqui.
create table if not exists public.seu_direito_questions (
  id uuid primary key default gen_random_uuid(),
  anonymous_id text not null,
  ip_hash text,
  question_hash text not null,
  question text,
  topic text,
  channel text not null default 'web',
  sensitive boolean not null default false,
  sensitivity_reason text,
  answered boolean not null default true,
  has_foundation boolean not null default false,
  sources jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists seu_direito_questions_anon_created_idx
  on public.seu_direito_questions (anonymous_id, created_at desc);

create index if not exists seu_direito_questions_created_idx
  on public.seu_direito_questions (created_at desc);

alter table public.seu_direito_questions enable row level security;

-- Leads da triagem interna (fase 1) e do rodízio futuro (fase 2).
create table if not exists public.seu_direito_leads (
  id uuid primary key default gen_random_uuid(),
  anonymous_id text not null,
  question_id uuid references public.seu_direito_questions (id),
  name text not null,
  contact text not null,
  topic text,
  specialty text,
  region text,
  status text not null default 'novo'
    check (status in ('novo', 'em_triagem', 'em_atendimento', 'convertido', 'descartado')),
  routing_mode text not null default 'internal'
    check (routing_mode in ('internal', 'round_robin')),
  assignee_lawyer_id uuid,
  round_robin_seq integer,
  consent boolean not null default false,
  source_channel text not null default 'web',
  created_at timestamptz not null default now()
);

create index if not exists seu_direito_leads_status_created_idx
  on public.seu_direito_leads (status, created_at desc);

create index if not exists seu_direito_leads_routing_idx
  on public.seu_direito_leads (routing_mode, specialty, region, created_at);

alter table public.seu_direito_leads enable row level security;
