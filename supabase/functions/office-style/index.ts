import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "jsr:@supabase/supabase-js@2"
import { requireUser } from "../_shared/requireUser.ts"
import { chatJson, logUsage, usageCount } from "../_shared/openai.ts"

// Estilo do escritório: o advogado envia de 2 a 6 peças (texto extraído no navegador)
// e a IA descreve como ele escreve. O gerador de peças passa a seguir esse perfil.
// As peças não são guardadas; só o perfil, sem nomes nem dados de clientes.
// action "learn": { samples: [{ name, text }] }  ·  action "delete"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

const DAILY_LIMIT = 10
const PER_SAMPLE = 40_000
const TOTAL = 180_000

const reply = (status: number, body: unknown) => Response.json(body, { status, headers: corsHeaders })

const SCHEMA = `{
  "resumo": "2 frases sobre o jeito de escrever do escritório",
  "tom": "ex.: técnico e direto, combativo, conciliador",
  "pessoa": "ex.: primeira pessoa do plural ('vem, respeitosamente'), terceira pessoa",
  "enderecamento": "modelo do endereçamento ao juízo, com [VARA] e [COMARCA] no lugar dos dados",
  "qualificacao": "modelo de como qualifica o cliente, com [NOME], [CPF] etc. no lugar dos dados",
  "estrutura": ["títulos das seções na ordem em que costuma usar"],
  "titulos": "como escreve os títulos (caixa alta, numeração romana, negrito)",
  "aberturas": ["frases típicas de abertura de seção"],
  "conectivos": ["conectivos e transições que mais usa"],
  "citacoes": "como cita lei, doutrina e jurisprudência (formato, com ou sem ementa, recuo)",
  "pedidos": "como estrutura os pedidos (alíneas, numeração, fórmula final)",
  "fechamento": "fórmula de encerramento ('Termos em que, pede deferimento.') e assinatura com [ADVOGADO] e [OAB]",
  "expressoes": ["expressões e jargões característicos"],
  "evitar": ["o que o escritório não costuma fazer"],
  "extensao": "extensão típica (curta, média, longa) e tamanho dos parágrafos",
  "exemploParagrafo": "um parágrafo curto no estilo do escritório, reescrito sem nenhum dado real"
}`

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders })
  const auth = await requireUser(req, corsHeaders)
  if (!auth.ok) return auth.response

  const body = await req.json().catch(() => ({}))
  const admin = createClient(Deno.env.get("SUPABASE_URL") || "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "", { auth: { persistSession: false } })

  if (body.action === "delete") {
    await admin.from("office_style_profiles").delete().eq("user_id", auth.userId)
    return reply(200, { ok: true })
  }

  const samples = (Array.isArray(body.samples) ? body.samples : [])
    .map((s: { name?: unknown; text?: unknown }) => ({ name: String(s?.name || "peça").slice(0, 120), text: String(s?.text || "").trim().slice(0, PER_SAMPLE) }))
    .filter((s: { text: string }) => s.text.length >= 800)
    .slice(0, 6)
  if (samples.length < 2) return reply(400, { error: "Envie pelo menos 2 peças com texto (PDF com texto, DOCX ou TXT)." })
  if ((await usageCount(admin, auth.userId, "office-style")) >= DAILY_LIMIT) {
    return reply(429, { error: "Você atingiu o limite de hoje. Tente amanhã." })
  }

  let budget = TOTAL
  const material = samples.map((s: { name: string; text: string }, i: number) => {
    const text = s.text.slice(0, Math.max(0, budget))
    budget -= text.length
    return `=== PEÇA ${i + 1}: ${s.name} ===\n${text}`
  }).join("\n\n")

  const profile = await chatJson<Record<string, unknown>>({
    system:
      "Você é um revisor jurídico que descreve o estilo de escrita de um escritório de advocacia brasileiro a partir de peças reais. " +
      "Descreva o ESTILO (estrutura, tom, fórmulas, formatação), não o conteúdo dos casos. " +
      "Nunca copie nomes de pessoas, CPF, CNPJ, endereços, números de processo, valores ou fatos dos casos: use marcadores como [NOME], [CPF], [VARA]. " +
      "Responda em JSON exatamente neste formato: " + SCHEMA,
    user: material,
    maxTokens: 2_500,
    timeoutMs: 90_000,
    temperature: 0.2,
  })
  if (!profile || typeof profile !== "object" || !profile.resumo) {
    return reply(503, { error: "Não foi possível aprender o estilo agora. Tente de novo em instantes." })
  }
  await logUsage(admin, auth.userId, "office-style")
  const row = {
    user_id: auth.userId,
    profile,
    sample_names: samples.map((s: { name: string }) => s.name),
    samples_count: samples.length,
    enabled: true,
    updated_at: new Date().toISOString(),
  }
  const { error } = await admin.from("office_style_profiles").upsert(row, { onConflict: "user_id" })
  if (error) return reply(500, { error: "O estilo foi lido, mas não conseguimos salvar. Tente de novo." })
  return reply(200, { ok: true, profile, samplesCount: samples.length, sampleNames: row.sample_names })
})
