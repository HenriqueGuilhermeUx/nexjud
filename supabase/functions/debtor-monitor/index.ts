import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "jsr:@supabase/supabase-js@2"
import { requireUser } from "../_shared/requireUser.ts"
import { fetchRegistry, normalizeCnpj, validCnpj } from "../_shared/companyRisk.ts"
import { ensureProviderMonitor, LIMITS, releaseProviderMonitor, userPlan } from "../_shared/debtors.ts"

// Monitoramento de devedores: o advogado cadastra CNPJs e recebe alerta de novo processo,
// execução fiscal, cobrança de outro credor, recuperação judicial ou falência.
// action: "list" | "add" { cnpj, label? } | "remove" { id }

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}
const reply = (status: number, body: unknown) => Response.json(body, { status, headers: corsHeaders })

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders })
  const auth = await requireUser(req, corsHeaders)
  if (!auth.ok) return auth.response
  const admin = createClient(Deno.env.get("SUPABASE_URL") || "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "", { auth: { persistSession: false } })
  const body = await req.json().catch(() => ({}))
  const action = String(body.action || "list")
  const plan = await userPlan(admin, auth.userId)
  const limit = plan ? LIMITS[plan].monitored : 0

  const list = async () => {
    const { data: debtors } = await admin.from("monitored_debtors").select("id,cnpj,company_name,label,created_at,last_event_at").eq("user_id", auth.userId).eq("active", true).order("created_at", { ascending: false })
    const cnpjs = (debtors || []).map((d: { cnpj: string }) => d.cnpj)
    const { data: events } = cnpjs.length
      ? await admin.from("debtor_events").select("id,cnpj,process_number,kind,polo,court,class_name,claim_value,started_at,link,created_at").in("cnpj", cnpjs).order("created_at", { ascending: false }).limit(100)
      : { data: [] }
    const { data: monitors } = cnpjs.length ? await admin.from("debtor_provider_monitors").select("cnpj,status").in("cnpj", cnpjs) : { data: [] }
    const status = new Map((monitors || []).map((m: { cnpj: string; status: string }) => [m.cnpj, m.status]))
    return { debtors: (debtors || []).map((d: { cnpj: string }) => ({ ...d, monitorStatus: status.get(d.cnpj) || "pending" })), events: events || [], limit, used: cnpjs.length }
  }

  if (action === "list") return reply(200, await list())

  if (action === "add") {
    if (!plan) return reply(403, { error: "O monitoramento de devedores está disponível para contas ativas do NexJud." })
    const cnpj = normalizeCnpj(body.cnpj)
    if (!validCnpj(cnpj)) return reply(400, { error: "CNPJ inválido. Confira os 14 dígitos." })
    const label = typeof body.label === "string" ? body.label.trim().slice(0, 120) || null : null
    const { data: existing } = await admin.from("monitored_debtors").select("id,active").eq("user_id", auth.userId).eq("cnpj", cnpj).maybeSingle()
    if (!existing?.active) {
      const { count } = await admin.from("monitored_debtors").select("id", { count: "exact", head: true }).eq("user_id", auth.userId).eq("active", true)
      if ((count || 0) >= limit) return reply(429, { error: `Seu limite é de ${limit} devedores monitorados. Remova um para incluir outro.` })
    }
    const { data: cachedDossier } = await admin.from("cnpj_dossier_cache").select("dossier").eq("cnpj", cnpj).maybeSingle()
    const companyName = cachedDossier?.dossier?.company?.name || (await fetchRegistry(cnpj))?.name || null
    const { error } = await admin.from("monitored_debtors").upsert({ user_id: auth.userId, cnpj, company_name: companyName, label, active: true }, { onConflict: "user_id,cnpj" })
    if (error) return reply(500, { error: "Não foi possível salvar agora. Tente de novo." })
    const monitor = await ensureProviderMonitor(admin, cnpj, auth.userId)
    return reply(200, {
      ok: true,
      warning: monitor.ok ? undefined : "Salvamos o devedor, mas o monitoramento no provedor não foi criado agora. Tentamos de novo automaticamente amanhã.",
      ...(await list()),
    })
  }

  if (action === "remove") {
    const id = String(body.id || "")
    const { data: row } = await admin.from("monitored_debtors").select("id,cnpj").eq("id", id).eq("user_id", auth.userId).maybeSingle()
    if (!row) return reply(404, { error: "Devedor não encontrado." })
    await admin.from("monitored_debtors").delete().eq("id", row.id)
    await releaseProviderMonitor(admin, row.cnpj)
    return reply(200, { ok: true, ...(await list()) })
  }

  return reply(400, { error: "Ação inválida." })
})
