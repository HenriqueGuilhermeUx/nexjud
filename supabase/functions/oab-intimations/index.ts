import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "jsr:@supabase/supabase-js@2"
import { requireUser } from "../_shared/requireUser.ts"
import { syncOab, type OabRow } from "../_shared/intimations.ts"

// "Buscar intimações agora": consulta o DJEN (gratuito) pelas OABs do usuário logado.
// Cada OAB é consultada no máximo 1x a cada 10 minutos por este botão; o case-monitor
// faz a busca diária automática de manhã.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

const MIN_INTERVAL_MS = 10 * 60_000

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders })
  const auth = await requireUser(req, corsHeaders)
  if (!auth.ok) return auth.response

  const admin = createClient(Deno.env.get("SUPABASE_URL") || "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "", { auth: { persistSession: false } })
  const { data: oabs, error } = await admin
    .from("lawyer_oabs")
    .select("id,user_id,uf,number,initialized_at,last_checked_at")
    .eq("user_id", auth.userId)
    .limit(5)
  if (error) return Response.json({ error: "Não foi possível ler suas OABs agora." }, { status: 500, headers: corsHeaders })
  if (!oabs?.length) return Response.json({ error: "Cadastre sua OAB para buscarmos as intimações." }, { status: 400, headers: corsHeaders })

  const results = []
  for (const row of oabs as OabRow[]) {
    const last = row.last_checked_at ? new Date(row.last_checked_at).getTime() : 0
    if (Date.now() - last < MIN_INTERVAL_MS) {
      results.push({ oab: `${row.uf} ${row.number}`, found: 0, inserted: 0, notified: 0, skipped: "recent" })
      continue
    }
    results.push(await syncOab(admin, row))
    await new Promise((r) => setTimeout(r, 800))
  }
  const failed = results.filter((r) => "error" in r && r.error)
  return Response.json({
    ok: failed.length < results.length,
    inserted: results.reduce((n, r) => n + (r.inserted || 0), 0),
    results: results.map((r) => ({ oab: r.oab, found: r.found, inserted: r.inserted, error: "error" in r ? r.error : undefined, skipped: "skipped" in r ? r.skipped : undefined })),
    message: failed.length && failed.length === results.length
      ? "O Diário de Justiça (DJEN) não respondeu agora. Tentamos de novo automaticamente amanhã de manhã."
      : undefined,
  }, { headers: corsHeaders })
})
