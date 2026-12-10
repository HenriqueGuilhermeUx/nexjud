import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "jsr:@supabase/supabase-js@2"
import { chatJson } from "../_shared/openai.ts"
import {
  DAILY_FREE_LIMIT,
  DAILY_REGISTERED_LIMIT,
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
  normalizeConsent,
  remainingToday,
  resolveLeadContact,
  saoPauloDayStartIso,
  validateAnswer,
  validateLeadInput,
  validateRegisterInput,
  type SeuDireitoAnswer,
} from "./logic.ts"

// "Seu Direito by NexJud" — IA jurídica gratuita dentro do NexJud.
// Superfície web própria: subdomínio seudireito.nexjudsolucoes.com.br (o
// mesmo deploy do site, com roteamento por host em src/App.tsx — a página
// principal não tem mais a rota /seu-direito). Sem login: 3 perguntas/dia
// por anonymous_id; quem se cadastra (ação `register`, nome + e-mail) tem
// 6/dia. Ações: ask / lead / register / status.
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

/** Canal de origem normalizado: web (padrão), app ou whatsapp. */
function channelOf(value: unknown): "web" | "app" | "whatsapp" {
  if (value === "whatsapp") return "whatsapp"
  if (value === "app") return "app"
  return "web"
}

type AdminClient = ReturnType<typeof createClient>

async function countAnsweredToday(
  admin: AdminClient,
  anonymousId: string,
  dayStart: string,
): Promise<number> {
  const { count } = await admin
    .from("seu_direito_questions")
    .select("id", { count: "exact", head: true })
    .eq("anonymous_id", anonymousId)
    .eq("answered", true)
    .gte("created_at", dayStart)
  return count || 0
}

/**
 * Limite diário do anonymous_id: 3 perguntas grátis sem cadastro; quem fez
 * o cadastro (ação `register`, tabela seu_direito_registrations) tem 6/dia.
 */
async function getDailyLimit(
  admin: AdminClient,
  anonymousId: string,
): Promise<{ limit: number; registered: boolean }> {
  const { data } = await admin
    .from("seu_direito_registrations")
    .select("id")
    .eq("anonymous_id", anonymousId)
    .maybeSingle()
  const registered = Boolean(data)
  return { limit: registered ? DAILY_REGISTERED_LIMIT : DAILY_FREE_LIMIT, registered }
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
      const { limit, registered } = await getDailyLimit(admin, anonymousId)
      const used = await countAnsweredToday(admin, anonymousId, dayStart)
      return json({ limit, used, remaining_today: remainingToday(used, limit), registered })
    }

    // --- register: cadastro pós-limite (nome + e-mail) p/ continuar no dia ---
    // Usado pelo WhatsApp: acima de 3/dia o canal pede nome + e-mail e chama
    // {action:'register', name, email, consent}. Quem se cadastra passa a
    // ter 6 perguntas/dia (DAILY_REGISTERED_LIMIT). Não cria conta no produto:
    // o v1 só libera perguntas e guarda o contato para a triagem.
    if (action === "register") {
      const validation = validateRegisterInput({
        name: body.name,
        email: body.email,
        contact: body.contact,
        consent: body.consent,
      })
      if (!validation.ok) return json({ error: validation.errors[0] }, 400)
      const consent = normalizeConsent(body.consent)
      const { error } = await admin.from("seu_direito_registrations").upsert(
        {
          anonymous_id: anonymousId,
          name: String(body.name).trim(),
          email: String(body.email ?? body.contact ?? "").trim(),
          consent: true,
          consent_detail: consent.detail,
          source_channel: channelOf(body.channel),
        },
        { onConflict: "anonymous_id" },
      )
      if (error) throw error
      const used = await countAnsweredToday(admin, anonymousId, dayStart)
      return json({
        ok: true,
        registered: true,
        limit: DAILY_REGISTERED_LIMIT,
        remaining_today: remainingToday(used, DAILY_REGISTERED_LIMIT),
      })
    }

    // --- lead: cadastro simples (nome + contato) p/ análise do caso ---
    if (action === "lead") {
      const validation = validateLeadInput({
        name: body.name,
        contact: body.contact,
        phone: body.phone,
        topic: body.topic,
        region: body.region,
        consent: body.consent,
      })
      if (!validation.ok) return json({ error: validation.errors[0] }, 400)
      const topic = isKnownTopic(String(body.topic || "")) ? String(body.topic) : null
      const consent = normalizeConsent(body.consent)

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
          contact: resolveLeadContact({ contact: body.contact, phone: body.phone }),
          topic,
          specialty: topic,
          region: body.region ? String(body.region) : null,
          status: "novo",
          routing_mode: "internal",
          assignee_lawyer_id: null,
          round_robin_seq: null,
          consent: true,
          consent_detail: consent.detail,
          source_channel: channelOf(body.channel),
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
        channel: channelOf(body.channel),
        sensitive: false,
        sensitivity_reason: "cnj_redirect",
        answered: false,
        has_foundation: false,
        sources: [],
      })
      const { limit: cnjLimit } = await getDailyLimit(admin, anonymousId)
      return json({
        needs_cnj: true,
        topic,
        limit: cnjLimit,
        message:
          "Para analisar um processo específico precisamos do número CNJ. Faça o teste gratuito do seu processo — é sem cadastro — e veja como a vara judicial onde seu processo tramita tem decidido.",
        remaining_today: remainingToday(
          await countAnsweredToday(admin, anonymousId, dayStart),
          cnjLimit,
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
        channel: channelOf(body.channel),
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

    // Limite diário: 3 perguntas grátis por anonymous_id (6 para quem se
    // cadastrou com nome + e-mail — ver ação `register`).
    const { limit } = await getDailyLimit(admin, anonymousId)
    const used = await countAnsweredToday(admin, anonymousId, dayStart)
    if (isLimitReached(used, limit)) {
      return json(
        {
          error:
            "Você usou suas perguntas grátis de hoje. Deixe nome e e-mail abaixo para continuar perguntando hoje — nossa triagem também pode entrar em contato sobre o seu caso.",
          limit: true,
          needs_signup: true,
          limit_per_day: limit,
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
        channel: channelOf(body.channel),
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
      limit,
      remaining_today: remainingToday(used + 1, limit),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error("seu-direito", message)
    return json({ error: "Não foi possível responder agora. Tente de novo em instantes." }, 500)
  }
})
