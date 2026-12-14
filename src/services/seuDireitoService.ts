import { getSupabase } from "@/lib/supabase"

// Cliente web do "Seu Direito by NexJud" (Edge Function `seu-direito`).
// Sem login: o limite de 3 perguntas/dia é por anonymous_id, guardado no
// navegador. A classificação de tema e os guardrails vivem no servidor;
// aqui ficam só os temas para exibição e o contrato de resposta.

export const SEU_DIREITO_ANON_KEY = "nexjud_seu_direito_anon_id"

export type SeuDireitoTopicId =
  | "trabalho"
  | "consumidor"
  | "familia"
  | "inss"
  | "dividas"
  | "transito"

export const SEU_DIREITO_TOPICS: { id: SeuDireitoTopicId; label: string; hint: string }[] = [
  { id: "trabalho", label: "Trabalho", hint: "Demissão, horas extras, férias, aviso prévio, FGTS" },
  { id: "consumidor", label: "Consumidor", hint: "Compra com defeito, cobrança indevida, atraso de voo, cancelamento" },
  { id: "familia", label: "Família", hint: "Pensão, guarda, divórcio" },
  { id: "inss", label: "INSS / Previdência", hint: "Aposentadoria, auxílio, revisão" },
  { id: "dividas", label: "Dívidas e nome sujo", hint: "Negociação, cobrança abusiva, prescrição" },
  { id: "transito", label: "Trânsito", hint: "Multas, CNH, recurso" },
]

export type SeuDireitoSource = { type: "lei" | "decisao"; ref: string; url?: string }

export type SeuDireitoAnswer = {
  o_que_a_lei_diz: string
  o_que_significa: string
  proximos_passos: string
}

export type SeuDireitoAskResponse = {
  question_id?: string
  answer?: SeuDireitoAnswer
  sources?: SeuDireitoSource[]
  has_foundation?: boolean
  topic?: string
  sensitive?: boolean
  needs_human?: boolean
  reason?: string
  needs_cnj?: boolean
  message?: string
  fallback?: boolean
  limit?: number
  remaining_today?: number
}

export type SeuDireitoStatus = { limit: number; used: number; remaining_today: number; registered?: boolean }

export type SeuDireitoLeadInput = {
  name: string
  contact: string
  topic?: string
  region?: string
  question_id?: string
  consent: boolean
}

export const SEU_DIREITO_DISCLAIMER =
  "Esta IA informa e organiza — não é advogada e não substitui uma consulta jurídica. Não prometemos resultado, prazo certo ou valor de indenização."

export function getAnonymousId(): string {
  try {
    const stored = localStorage.getItem(SEU_DIREITO_ANON_KEY)
    if (stored) return stored
    const id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `anon-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    localStorage.setItem(SEU_DIREITO_ANON_KEY, id)
    return id
  } catch {
    return `anon-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  }
}

async function readInvokeError(error: unknown): Promise<string | null> {
  try {
    const payload = await (error as { context?: Response })?.context?.json?.()
    if (typeof payload?.error === "string") return payload.error
  } catch {
    // mantém a mensagem padrão
  }
  return null
}

export async function getSeuDireitoStatus(): Promise<SeuDireitoStatus | null> {
  try {
    const client = getSupabase()
    const { data, error } = await client.functions.invoke("seu-direito", {
      body: { action: "status", anonymous_id: getAnonymousId() },
    })
    if (error) return null
    return data as SeuDireitoStatus
  } catch {
    return null
  }
}

export async function askSeuDireito(
  question: string,
  topic?: string,
): Promise<{ data: SeuDireitoAskResponse | null; error: string | null; limitReached: boolean }> {
  const fallback = "Não foi possível responder agora. Tente de novo em instantes."
  try {
    const client = getSupabase()
    const { data, error } = await client.functions.invoke("seu-direito", {
      body: { question, topic: topic || undefined, channel: "web", anonymous_id: getAnonymousId() },
    })
    if (!error) return { data: data as SeuDireitoAskResponse, error: null, limitReached: false }
    let payload: { error?: string; limit?: boolean } | null = null
    try {
      payload = await (error as { context?: Response })?.context?.json?.()
    } catch {
      // sem corpo: usa a mensagem padrão
    }
    const message = (payload && typeof payload.error === "string" ? payload.error : null) || fallback
    return { data: null, error: message, limitReached: payload?.limit === true }
  } catch {
    return { data: null, error: fallback, limitReached: false }
  }
}

export async function submitSeuDireitoLead(
  input: SeuDireitoLeadInput,
): Promise<{ data: { ok: boolean; lead_id?: string } | null; error: string | null }> {
  const fallback = "Não foi possível enviar agora. Tente de novo em instantes."
  if (!input.consent) {
    return { data: null, error: "É preciso aceitar o uso dos seus dados para contato." }
  }
  if (input.name.trim().length < 2) {
    return { data: null, error: "Informe seu nome." }
  }
  try {
    const client = getSupabase()
    const { data, error } = await client.functions.invoke("seu-direito", {
      body: {
        action: "lead",
        name: input.name.trim(),
        contact: input.contact.trim(),
        topic: input.topic || undefined,
        region: input.region || undefined,
        question_id: input.question_id || undefined,
        consent: true,
        channel: "web",
        anonymous_id: getAnonymousId(),
      },
    })
    if (!error) return { data: data as { ok: boolean; lead_id?: string }, error: null }
    return { data: null, error: (await readInvokeError(error)) || fallback }
  } catch {
    return { data: null, error: fallback }
  }
}

/** Cadastro pós-limite: nome + e-mail libera +3 perguntas no dia (6/dia). */
export async function registerSeuDireito(input: {
  name: string
  email: string
  consent: boolean
}): Promise<{ data: { ok: boolean; limit: number; remaining_today: number } | null; error: string | null }> {
  if (!input.consent) return { data: null, error: "É preciso aceitar o uso dos seus dados para o cadastro." }
  if (input.name.trim().length < 2) return { data: null, error: "Informe seu nome." }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim()))
    return { data: null, error: "Informe um e-mail válido para liberar as perguntas extras." }
  try {
    const client = getSupabase()
    const { data, error } = await client.functions.invoke("seu-direito", {
      body: {
        action: "register",
        name: input.name.trim(),
        email: input.email.trim(),
        consent: true,
        channel: "web",
        anonymous_id: getAnonymousId(),
      },
    })
    if (!error) return { data: data as { ok: boolean; limit: number; remaining_today: number }, error: null }
    return { data: null, error: (await readInvokeError(error)) || "Não foi possível cadastrar agora." }
  } catch {
    return { data: null, error: "Não foi possível cadastrar agora." }
  }
}
