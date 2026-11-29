import { supabase } from "@/lib/supabase"

export async function generateDraft({
  caseText,
  draftType,
  focus,
  useOfficeStyle,
}: {
  caseText: string
  draftType: string
  focus?: string
  useOfficeStyle?: boolean
}) {
  const { data, error } = await supabase.functions.invoke("draft-generator", {
    body: {
      caseText,
      draftType,
      focus,
      useOfficeStyle,
    },
  })

  if (error) {
    console.error("Erro no Draft Generator:", error)
    throw error
  }

  return data
}
