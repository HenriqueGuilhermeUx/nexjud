import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "jsr:@supabase/supabase-js@2"
import { requireUser } from "../_shared/requireUser.ts"
import { buildDossier, fetchRegistry, litigationProvider, normalizeCnpj, validCnpj } from "../_shared/companyRisk.ts"
import { LIMITS, userPlan } from "../_shared/debtors.ts"

// "Antes de processar, veja se a empresa paga": dossiê de um CNPJ.
// Processos (provedor em _shared/companyRisk.ts) + cadastro na Receita (BrasilAPI, gratuito).
// Cache compartilhado de 30 dias por CNPJ. Limite por usuário em 30 dias (LIMITS); reabrir um
// CNPJ já consultado no período não conta de novo.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}
const CACHE_DAYS = 30
const MAX_PAGES = 10 // até 1.000 processos mais recentes (1ª página R$ 4,50; demais ~R$ 0,05 a cada 200)

const reply = (status: number, body: unknown) => Response.json(body, { status, headers: corsHeaders })

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders })
  const auth = await requireUser(req, corsHeaders)
  if (!auth.ok) return auth.response
  const admin = createClient(Deno.env.get("SUPABASE_URL") || "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "", { auth: { persistSession: false } })
  const body = await req.json().catch(() => ({}))
  const cnpj = normalizeCnpj(body.cnpj)
  if (!validCnpj(cnpj)) return reply(400, { error: "CNPJ inválido. Confira os 14 dígitos." })

  const plan = await userPlan(admin, auth.userId)
  if (!plan) return reply(403, { error: "O dossiê de CNPJ está disponível para contas ativas do NexJud." })
  const limit = LIMITS[plan].dossiersPer30d
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString()

  const { data: previous } = await admin.from("cnpj_dossier_requests").select("id,updated_at").eq("user_id", auth.userId).eq("cnpj", cnpj).maybeSingle()
  const alreadyCounted = previous && previous.updated_at >= since
  const { count: used } = await admin.from("cnpj_dossier_requests").select("id", { count: "exact", head: true }).eq("user_id", auth.userId).gte("updated_at", since)
  if (!alreadyCounted && (used || 0) >= limit) {
    return reply(429, { error: `Você já usou os ${limit} ${limit === 1 ? "dossiê" : "dossiês"} dos últimos 30 dias. Os já consultados continuam abertos no histórico.`, used, limit })
  }

  const { data: cached } = await admin.from("cnpj_dossier_cache").select("dossier,fetched_at").eq("cnpj", cnpj).maybeSingle()
  let dossier = cached && cached.fetched_at >= new Date(Date.now() - CACHE_DAYS * 86_400_000).toISOString() ? cached.dossier : null
  const fromCache = Boolean(dossier)

  if (!dossier) {
    const provider = litigationProvider()
    const [fetched, registry] = await Promise.all([provider.fetchCompanyProcesses(cnpj, MAX_PAGES), fetchRegistry(cnpj)])
    if (fetched.credits > 0) {
      await admin.from("provider_usage").insert({ user_id: auth.userId, provider: provider.name, route: "envolvido/processos", credits_cents: Math.round(fetched.credits) })
    }
    if (!fetched.ok) {
      return reply(503, {
        error: fetched.status === 402
          ? "A consulta de processos está temporariamente indisponível (saldo do provedor de dados). Avise o suporte do NexJud."
          : "O provedor de dados não respondeu agora. Tente de novo em alguns minutos.",
      })
    }
    dossier = buildDossier(cnpj, provider.name, fetched, registry)
    await admin.from("cnpj_dossier_cache").upsert({ cnpj, provider: provider.name, dossier, credits_cents: Math.round(fetched.credits), fetched_at: new Date().toISOString() }, { onConflict: "cnpj" })
  }

  const now = new Date().toISOString()
  await admin.from("cnpj_dossier_requests").upsert({
    user_id: auth.userId,
    cnpj,
    company_name: dossier.company?.name || null,
    risk_level: dossier.risk?.level || null,
    updated_at: alreadyCounted ? previous!.updated_at : now,
  }, { onConflict: "user_id,cnpj" })

  const { data: monitored } = await admin.from("monitored_debtors").select("id").eq("user_id", auth.userId).eq("cnpj", cnpj).eq("active", true).maybeSingle()
  return reply(200, { dossier, fromCache, monitored: Boolean(monitored), usage: { used: alreadyCounted ? used : (used || 0) + 1, limit } })
})
