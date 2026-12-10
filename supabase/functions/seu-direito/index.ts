import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "jsr:@supabase/supabase-js@2"
import { chatJson } from "../_shared/openai.ts"
import {
  DAILY_FREE_LIMIT,
  MAX_LEADS_PER_DAY,
  MAX_QUESTION_CHARS,
  MIN_QUESTION_CHARS,
  SENSITIVE_MESSAGES,
  buildSystemPrompt,
  buildUserPrompt,
  classifyTopic,
  containsForbiddenPromise,
  detectCnjInQuestion,
  detectSensitivity,
  fallbackAnswer,
  isKnownTopic,
  isLimitReached,
  normalizeAnonymousId,
  remainingToday,
  saoPauloDayStartIso,
  validateAnswer,
  validateLeadInput,
  type SeuDireitoAnswer,
} from "./logic.ts"

// "Seu Direito by NexJud" — IA jurídica gratuita dentro do NexJud.
// Superfície pública (sem login): 3 perguntas/dia por anonymous_id.
// NÃO é uma extensão do legal-chat-ai: aquele exige sessão de advogado e
// responde como estrategista de litígio (chance, tática, Victory Plan).
// Este responde ao público leigo, com guardrails (fundamento ou silêncio,
// sem promessa de resultado) e vai para humano em tema sensível.
// Provedor: OpenAI via OPENAI_API_KEY, mesmo padrão do _shared/openai.ts
// (chatJson, JSON mode, gpt-4o-mini — o mesmo modelo do legal-chat-ai).
// Fase 1: leads ficam internos (routing_mode='internal'). Fase 2: os
// campos region/specialty/assignee_lawyer_id/round_robin_seq já existem
// para o rodízio por região e especialidade entre assinantes do NexJud.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: corsHeaders })

async function sha256(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for") || ""
  return forwarded.split(",")[0].trim() || req.headers.get("cf-connecting-ip") || "unknown"
}

async function askWithGuardrails(
  question: string,
  topic: ReturnType<typeof classifyTopic>,
): Promise<{ answer: SeuDireitoAnswer; fallback: boolean }> {
  const system = buildSystemPrompt()
  const user = buildUserPrompt(question, topic)
  const first = await chatJson<SeuDireitoAnswer>({
    system,
    user,
    model: "gpt-4o-mini",
    temperature: 0.2,
    maxTokens: 2000,
  })
  const check = (value: unknown): value is SeuDireitoAnswer => {
    if (!value || !validateAnswer(value).ok) return false
    const a = value as SeuDireitoAnswer
    return !containsForbiddenPromise(
      `${a.o_que_a_lei_diz} ${a.o_que_significa} ${a.proximos_passos}`,
    )
  }
  if (check(first)) return { answer: first as SeuDireitoAnswer, fallback: false }

  // Uma tentativa de correção: pede de novo, apontando o problema, sem
  // expor o texto interno da validação ao modelo além do necessário.
  const retry = await chatJson<SeuDireitoAnswer>({
    system,
    user:
      `${user}\n\nSua resposta anterior veio fora do formato ou com promessa de resultado. ` +
      `Responda de novo, em JSON válido no formato pedido, sem citar lei ou decisão que você não tenha certeza, ` +
      `sem % de chance, sem prazo certo e sem valor de indenização. Se não tiver fundamento, use has_foundation=false e sources=[].`,
    model: "gpt-4o-mini",
    temperature: 0.2,
    maxTokens: 2000,
  })
  if (check(retry)) return { answer: retry as SeuDireitoAnswer, fallback: false }

  // Falha ou resposta inválida: resposta segura, sem fundamento inventado.
  return { answer: fallbackAnswer(), fallback: true }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders })
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405)

  const url = Deno.env.get("SUPABASE_URL") || ""
  const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || ""
  if (!url || !serviceRole) return json({ error: "Serviço indisponível no momento." }, 503)

  const admin = createClient(url, serviceRole, { auth: { persistSession: false } })
  const body = await req.json().catch(() => ({}))
  const action = String(body.action || "ask")

  try {
    const anonymousId = normalizeAnonymousId(body.anonymous_id)
    if (!anonymousId) {
      return json({ error: "Identificador anônimo inválido. Recarregue a página e tente de novo." }, 400)
    }
    const ipHash = await sha256(`${clientIp(req)}|${url}`)
    const dayStart = saoPauloDayStartIso()

    // --- status: quanto do limite resta, sem consumir nada ---
    if (action === "status") {
      const { count } = await admin
        .from("seu_direito_questions")
        .select("id", { count: "exact", head: true })
        .eq("anonymous_id", anonymousId)
        .eq("answered", true)
        .gte("created_at", dayStart)
      const used = count || 0
      return json({ limit: DAILY_FREE_LIMIT, used, remaining_today: remainingToday(used) })
    }

    // --- lead: cadastro simples (nome + contato) p/ análise do caso ---
    if (action === "lead") {
      const validation = validateLeadInput({
        name: body.name,
        contact: body.contact,
        topic: body.topic,
        region: body.region,
        consent: body.consent,
      })
      if (!validation.ok) return json({ error: validation.errors[0] }, 400)
      const topic = isKnownTopic(String(body.topic || "")) ? String(body.topic) : null

      const { count: leadCount } = await admin
        .from("seu_direito_leads")
        .select("id", { count: "exact", head: true })
        .eq("anonymous_id", anonymousId)
        .gte("created_at", dayStart)
      if ((leadCount || 0) >= MAX_LEADS_PER_DAY) {
        return json({ error: "Você já deixou seus dados hoje. Nossa triagem entra em contato." }, 429)
      }

      const { data, error } = await admin
        .from("seu_direito_leads")
        .insert({
          anonymous_id: anonymousId,
          question_id: body.question_id || null,
          name: String(body.name).trim(),
          contact: String(body.contact).trim(),
          topic,
          specialty: topic,
          region: body.region ? String(body.region) : null,
          status: "novo",
          routing_mode: "internal",
          assignee_lawyer_id: null,
          round_robin_seq: null,
          consent: true,
          source_channel: body.channel === "whatsapp" ? "whatsapp" : "web",
        })
        .select("id")
        .single()
      if (error) throw error
      return json({ ok: true, lead_id: data.id })
    }

    if (action !== "ask") return json({ error: "Ação inválida." }, 400)

    // --- ask: pergunta gratuita ---
    const question = String(body.question || "").trim()
    if (question.length < MIN_QUESTION_CHARS) {
      return json({ error: "Escreva sua dúvida com um pouco mais de detalhe (pelo menos 10 caracteres)." }, 400)
    }
    if (question.length > MAX_QUESTION_CHARS) {
      return json({ error: "Sua pergunta ficou longa demais. Resuma em até 1000 caracteres." }, 400)
    }
    const topic = classifyTopic(question, body.topic)
    const questionHash = await sha256(question)

    // Processo específico com CNJ: o caminho é o teste de CNJ, não a IA.
    const cnj = detectCnjInQuestion(question)
    if (cnj) {
      await admin.from("seu_direito_questions").insert({
        anonymous_id: anonymousId,
        ip_hash: ipHash,
        question_hash: questionHash,
        question: null,
        topic,
        channel: body.channel === "whatsapp" ? "whatsapp" : "web",
        sensitive: false,
        sensitivity_reason: "cnj_redirect",
        answered: false,
        has_foundation: false,
        sources: [],
      })
      return json({
        needs_cnj: true,
        topic,
        message:
          "Para analisar um processo específico precisamos do número CNJ. Faça o teste gratuito do seu processo — é sem cadastro — e veja como a vara judicial onde seu processo tramita tem decidido.",
        remaining_today: remainingToday(
          (await admin.from("seu_direito_questions").select("id", { count: "exact", head: true }).eq("anonymous_id", anonymousId).eq("answered", true).gte("created_at", dayStart)).count || 0,
        ),
      })
    }

    // Tema sensível: sem resposta automática, vai para humano.
    const sensitivity = detectSensitivity(question)
    if (sensitivity.sensitive && sensitivity.reason) {
      await admin.from("seu_direito_questions").insert({
        anonymous_id: anonymousId,
        ip_hash: ipHash,
        question_hash: questionHash,
        question: null,
        topic,
        channel: body.channel === "whatsapp" ? "whatsapp" : "web",
        sensitive: true,
        sensitivity_reason: sensitivity.reason,
        answered: false,
        has_foundation: false,
        sources: [],
      })
      return json({
        sensitive: true,
        needs_human: true,
        reason: sensitivity.reason,
        topic,
        message: SENSITIVE_MESSAGES[sensitivity.reason],
      })
    }

    // Limite diário: 3 perguntas grátis por anonymous_id.
    const { count: usedCount } = await admin
      .from("seu_direito_questions")
      .select("id", { count: "exact", head: true })
      .eq("anonymous_id", anonymousId)
      .eq("answered", true)
      .gte("created_at", dayStart)
    const used = usedCount || 0
    if (isLimitReached(used)) {
      return json(
        {
          error:
            "Você usou suas 3 perguntas grátis de hoje. Deixe nome e e-mail abaixo para continuar — nossa triagem entra em contato e você pode perguntar novamente amanhã.",
          limit: true,
          needs_signup: true,
          remaining_today: 0,
        },
        429,
      )
    }

    const { answer, fallback } = await askWithGuardrails(question, topic)

    const { data: saved, error: saveError } = await admin
      .from("seu_direito_questions")
      .insert({
        anonymous_id: anonymousId,
        ip_hash: ipHash,
        question_hash: questionHash,
        question,
        topic,
        channel: body.channel === "whatsapp" ? "whatsapp" : "web",
        sensitive: false,
        sensitivity_reason: null,
        answered: true,
        has_foundation: answer.has_foundation,
        sources: answer.sources,
      })
      .select("id")
      .single()
    if (saveError) throw saveError

    // Custo da chamada (auditoria do piloto), sem bloquear a resposta.
    try {
      await admin.from("provider_usage").insert({
        user_id: null,
        provider: "openai",
        route: "seu-direito/ask",
        credits_cents: 0,
      })
    } catch { /* auditoria de uso não bloqueia a resposta */ }

    return json({
      question_id: saved.id,
      answer: {
        o_que_a_lei_diz: answer.o_que_a_lei_diz,
        o_que_significa: answer.o_que_significa,
        proximos_passos: answer.proximos_passos,
      },
      sources: answer.sources,
      has_foundation: answer.has_foundation,
      topic,
      sensitive: false,
      fallback,
      remaining_today: remainingToday(used + 1),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error("seu-direito", message)
    return json({ error: "Não foi possível responder agora. Tente de novo em instantes." }, 500)
  }
})
