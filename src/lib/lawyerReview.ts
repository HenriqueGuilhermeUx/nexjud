// Registro de revisão do advogado por peça (N3) — gated.
// Desligado por padrão: só liga com VITE_LAWYER_REVIEW_LOG_ENABLED=true
// DEPOIS de aplicar supabase/migrations/20270101_draft_lawyer_review.sql.
// Sem a flag, nenhuma UI nova aparece e nenhuma escrita nova acontece.

export interface LawyerReview {
  reviewed_by_name?: string | null
  reviewed_by_oab?: string | null
  reviewed_at?: string | null
  review_note?: string | null
}

export function isLawyerReviewLogEnabled(
  flag: string | undefined = import.meta.env.VITE_LAWYER_REVIEW_LOG_ENABLED,
): boolean {
  return flag === "true"
}

export function hasLawyerReview(draft: LawyerReview | null | undefined): boolean {
  return Boolean(draft?.reviewed_by_name?.trim() && draft?.reviewed_at)
}

export function validateLawyerReview(input: {
  name: string
  oab?: string
  note?: string
}): { name: string; oab: string | null; note: string | null } {
  const name = input.name.trim()
  if (name.length < 3) throw new Error("Informe o nome de quem revisou a peça.")
  if (name.length > 160) throw new Error("Nome muito longo.")
  const oab = input.oab?.trim().toUpperCase() || null
  if (oab && oab.length > 40) throw new Error("OAB muito longa.")
  const note = input.note?.trim() || null
  if (note && note.length > 1000) throw new Error("Nota de revisão muito longa (máx. 1000 caracteres).")
  return { name, oab, note }
}

export function formatLawyerReview(draft: LawyerReview): string | null {
  if (!hasLawyerReview(draft)) return null
  const when = new Date(draft.reviewed_at as string).toLocaleString("pt-BR")
  const oab = draft.reviewed_by_oab?.trim() ? ` (OAB ${draft.reviewed_by_oab.trim()})` : ""
  return `Revisado por ${draft.reviewed_by_name?.trim()}${oab} em ${when}`
}
