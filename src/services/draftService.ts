import { supabase } from "@/lib/supabase"
import { validateLawyerReview } from "@/lib/lawyerReview"

export async function saveDraft({
  userId,
  title,
  draftType,
  caseText,
  focus,
  result,
  caseId,
}: {
  userId: string
  title: string
  draftType: string
  caseText: string
  focus: string
  result: any
  caseId?: string | null
}) {
  const { data, error } = await supabase
    .from("drafts")
    .insert({
      user_id: userId,
      case_id: caseId || null,
      title,
      draft_type: draftType,
      case_text: caseText,
      focus,
      result,
    })
    .select()
    .single()

  if (error) throw error
  return data
}

export async function getUserDrafts(userId: string) {
  const { data, error } = await supabase
    .from("drafts")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })

  if (error) throw error
  return data || []
}

export async function deleteDraft(id: string) {
  const { error } = await supabase
    .from("drafts")
    .delete()
    .eq("id", id)

  if (error) throw error
}

// N3 (gated na UI por VITE_LAWYER_REVIEW_LOG_ENABLED): registra quem revisou
// a peça e quando. Exige a migration 20270101_draft_lawyer_review.sql aplicada
// (colunas + policy de update próprio); sem ela o update falha e nada muda.
export async function registerLawyerReview({
  draftId,
  userId,
  name,
  oab,
  note,
}: {
  draftId: string
  userId: string
  name: string
  oab?: string
  note?: string
}) {
  const clean = validateLawyerReview({ name, oab, note })
  const { data, error } = await supabase
    .from("drafts")
    .update({
      reviewed_by_name: clean.name,
      reviewed_by_oab: clean.oab,
      reviewed_at: new Date().toISOString(),
      review_note: clean.note,
    })
    .eq("id", draftId)
    .eq("user_id", userId)
    .select()
    .single()

  if (error) throw error
  return data
}
