import { supabase } from "@/lib/supabase"

export type MayaMessage = { role: "user" | "assistant"; content: string }

export const MAYA_SUGGESTIONS = [
  "O que tenho de prazo esta semana?",
  "Resume o que mudou nos meus processos",
  "Como funciona o teste gratuito por CNJ?",
  "Escreve uma mensagem de acompanhamento para o meu cliente",
] as const

export const MAYA_ENABLED = import.meta.env.VITE_MAYA_ENABLED === "true"

const FALLBACK = "Não foi possível falar com a Maya agora. Tente de novo em instantes."

/** Pergunta à Maya (via proxy server-side /api/maya/assistant). */
export async function askMaya(
  message: string,
  history: MayaMessage[],
): Promise<{ response: string | null; error: string | null }> {
  try {
    const { data: { session } } = await supabase.auth.getSession()
    const token = session?.access_token
    if (!token) return { response: null, error: "Faça login de novo para falar com a Maya." }

    const response = await fetch("/api/maya/assistant", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ message, conversationHistory: history.slice(-12) }),
      signal: AbortSignal.timeout(30_000),
    })
    const payload = await response.json().catch(() => ({}))
    if (response.status === 503) return { response: null, error: "A Maya ainda não foi ativada neste ambiente." }
    if (!response.ok || !payload?.response) return { response: null, error: FALLBACK }
    return { response: String(payload.response), error: null }
  } catch {
    return { response: null, error: FALLBACK }
  }
}
