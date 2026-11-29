import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "jsr:@supabase/supabase-js@2"
import { requireUser } from "../_shared/requireUser.ts"
import { chatJson, logUsage, usageCount } from "../_shared/openai.ts"
import { formatBrDate } from "../_shared/deadlines.ts"

// Mensagem para o cliente do advogado, em linguagem simples, sobre uma novidade do processo.
// Entrada: { intimationId } ou { noticeId } ou { caseId }, e opcionalmente clientName e tone.
// O advogado revisa e envia (WhatsApp, e-mail ou copiar). Nada é enviado por aqui.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

const DAILY_LIMIT = 80

// deno-lint-ignore no-explicit-any
type Any = any

const reply = (status: number, body: unknown) => Response.json(body, { status, headers: corsHeaders })

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders })
  const auth = await requireUser(req, corsHeaders)
  if (!auth.ok) return auth.response

  const body = await req.json().catch(() => ({}))
  const admin = createClient(Deno.env.get("SUPABASE_URL") || "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "", { auth: { persistSession: false } })
  if ((await usageCount(admin, auth.userId, "client-update")) >= DAILY_LIMIT) {
    return reply(429, { error: "Você atingiu o limite de mensagens de hoje. Tente amanhã." })
  }

  const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null)
  let event: Any = null
  let caseRow: Any = null

  const intimationId = uuid(body.intimationId)
  const noticeId = uuid(body.noticeId)
  let caseId = uuid(body.caseId)

  if (intimationId) {
    const { data } = await admin.from("oab_intimations").select("*").eq("id", intimationId).eq("user_id", auth.userId).maybeSingle()
    if (!data) return reply(404, { error: "Intimação não encontrada." })
    event = {
      tipo: data.document_type || "Intimação",
      data: formatBrDate(data.available_date),
      orgao: data.judging_body,
      tribunal: data.court,
      processo: data.process_number,
      prazo: data.deadline ? `${data.deadline.label}, até ${formatBrDate(data.deadline.dueDate)}` : null,
      texto: String(data.text_excerpt || "").slice(0, 3500),
    }
    caseId = caseId || data.case_id
  } else if (noticeId) {
    const { data } = await admin.from("automation_notifications").select("*").eq("id", noticeId).eq("user_id", auth.userId).maybeSingle()
    if (!data) return reply(404, { error: "Novidade não encontrada." })
    event = { tipo: data.title, resumo: data.message, processo: data.metadata?.process_number, data: formatBrDate(data.metadata?.date) }
    caseId = caseId || data.case_id
  }

  if (caseId) {
    const { data } = await admin.from("legal_cases").select("id,title,client_name,process_number,court,opponent_name").eq("id", caseId).eq("user_id", auth.userId).maybeSingle()
    caseRow = data
    if (caseRow && !event) {
      const { data: last } = await admin
        .from("legal_process_movement_events")
        .select("movement_name,movement_date,impact_summary,recommended_action,movement_payload")
        .eq("user_id", auth.userId)
        .eq("case_id", caseId)
        .order("movement_date", { ascending: false, nullsFirst: false })
        .limit(1)
        .maybeSingle()
      if (last) {
        event = {
          tipo: last.movement_name,
          data: formatBrDate(last.movement_date),
          resumo: last.impact_summary,
          proximoPasso: last.recommended_action,
          texto: String(last.movement_payload?.text || "").slice(0, 3000),
        }
      }
    }
  }
  if (!event) return reply(400, { error: "Escolha uma novidade ou intimação para escrever a mensagem." })

  const clientName = String(body.clientName || caseRow?.client_name || "").trim().slice(0, 80)
  if (caseRow && body.clientName && body.clientName !== caseRow.client_name) {
    await admin.from("legal_cases").update({ client_name: clientName }).eq("id", caseRow.id).eq("user_id", auth.userId)
  }
  const { data: profile } = await admin.from("profiles").select("name").eq("id", auth.userId).maybeSingle()
  const lawyer = String(profile?.name || "").trim()
  const tone = body.tone === "formal" ? "formal e cordial" : "próximo, cordial e simples"

  const result = await chatJson<{ message?: string; subject?: string; clientAction?: string | null }>({
    system:
      "Você é um advogado brasileiro escrevendo ao seu cliente (pessoa leiga) sobre uma novidade no processo dele. " +
      "Escreva em português do Brasil, tom " + tone + ", para ser lida no WhatsApp: 70 a 170 palavras, parágrafos curtos, sem markdown. " +
      "Estrutura: cumprimento com o nome do cliente (se houver); o que aconteceu, sem juridiquês (explique termos técnicos em poucas palavras); " +
      "o que isso significa na prática; o que o escritório vai fazer agora; se o cliente precisa fazer algo (documento, informação, pagamento de custas), só se o texto indicar; " +
      "encerramento colocando-se à disposição e assinatura com o nome do advogado (se não houver, use [Seu nome]). " +
      "Regras: não invente fatos que não estejam nos dados; não prometa nem estime resultado; não use percentuais; " +
      "não exponha o número completo do processo nem dados da outra parte além do necessário; não cite datas de prazo ao cliente, diga só que o escritório está atento ao prazo. " +
      "Responda em JSON: {message, subject (assunto curto para e-mail), clientAction (o que o cliente precisa fazer, ou null)}.",
    user: JSON.stringify({
      cliente: clientName || null,
      advogado: lawyer || null,
      processo: caseRow?.title || event.processo || null,
      novidade: event,
    }),
    maxTokens: 700,
    timeoutMs: 40_000,
    temperature: 0.3,
  })
  if (!result?.message) return reply(503, { error: "Não foi possível escrever a mensagem agora. Tente de novo em instantes." })
  await logUsage(admin, auth.userId, "client-update")
  return reply(200, {
    message: String(result.message).slice(0, 2500),
    subject: String(result.subject || "Atualização do seu processo").slice(0, 140),
    clientAction: result.clientAction ? String(result.clientAction).slice(0, 300) : null,
    clientName: clientName || null,
  })
})
