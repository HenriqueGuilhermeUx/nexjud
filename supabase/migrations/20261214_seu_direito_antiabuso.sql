-- Seu Direito — anti-abuso por IP (auditoria 13/12/2026).
-- ip_hash (SHA-256, nunca o IP puro) no lead, para teto por IP/dia que não
-- zera trocando de browser ID. Índice para as contagens diárias por IP.
alter table public.seu_direito_leads
  add column if not exists ip_hash text;

create index if not exists seu_direito_questions_ip_created_idx
  on public.seu_direito_questions (ip_hash, created_at desc);

create index if not exists seu_direito_leads_ip_created_idx
  on public.seu_direito_leads (ip_hash, created_at desc);
