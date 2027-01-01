-- NexJud N3: registro de revisão do advogado em cada peça (minuta salva).
-- GATED: esta migration NÃO é aplicada automaticamente. Aplicar manualmente
-- no Supabase e só então ligar VITE_LAWYER_REVIEW_LOG_ENABLED=true no site.
-- Sem flag, o app não mostra a UI nem escreve nestas colunas.
-- Aditiva e idempotente: nenhuma coluna existente é alterada/removida.

alter table public.drafts
  add column if not exists reviewed_by_name text,
  add column if not exists reviewed_by_oab text,
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_note text;

comment on column public.drafts.reviewed_by_name is 'N3: nome do advogado que registrou a revisão da peça';
comment on column public.drafts.reviewed_by_oab is 'N3: OAB informada por quem revisou (opcional, autodeclarada)';
comment on column public.drafts.reviewed_at is 'N3: quando a revisão foi registrada';
comment on column public.drafts.review_note is 'N3: nota opcional da revisão';

-- drafts hoje tem policies de select/insert/delete próprios, mas nenhuma de
-- update: sem esta policy o registro de revisão falharia por RLS.
drop policy if exists "Users can update own drafts" on public.drafts;
create policy "Users can update own drafts" on public.drafts as permissive for update to public
  using ((auth.uid() = user_id))
  with check ((auth.uid() = user_id));
