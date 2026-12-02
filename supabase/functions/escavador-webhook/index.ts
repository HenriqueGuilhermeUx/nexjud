import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "jsr:@supabase/supabase-js@2"
import { formatCnj } from "../_shared/cnj.ts"
import { handleNewProcess } from "../_shared/debtors.ts"

// Recebe os callbacks do Escavador (URL cadastrada no painel da API, página de callbacks):
//   https://<projeto>.supabase.co/functions/v1/escavador-webhook?token=<ESCAVADOR_WEBHOOK_TOKEN>
// Não confia no conteúdo: só extrai os números CNJ e marca os casos monitorados para o
// case-monitor buscar as movimentações na próxima rodada (pela API, com a nossa chave).

const CNJ_RE = /\b(\d{7})-?(\d{2})\.?(\d{4})\.?(\d)\.?(\d{2})\.?(\d{4})\b/g

function sameSecret(a: string, b: string) {
  if (!a || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 })
  const admin = createClient(Deno.env.get("SUPABASE_URL") || "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "", { auth: { persistSession: false } })
  const token = new URL(req.url).searchParams.get("token") || ""
  let expected = Deno.env.get("ESCAVADOR_WEBHOOK_TOKEN") || ""
  if (!expected) {
    const { data } = await admin.from("app_secrets").select("value").eq("name", "escavador_webhook").maybeSingle()
    expected = data?.value || ""
  }
  if (!sameSecret(token, expected)) return Response.json({ error: "unauthorized" }, { status: 401 })

  const raw = (await req.text()).slice(0, 2_000_000)

  // Monitoramento de devedores: "novo_processo" de um monitoramento de novos processos (por CNPJ).
  // Só usamos o id do monitoramento (tem que ser um dos nossos) e o número; a capa é buscada pela API.
  let payload: Record<string, any> | null = null
  try { payload = JSON.parse(raw) } catch { payload = null }
  if (payload?.event === "novo_processo") {
    const externalId = String(payload?.monitoramento?.id ?? "")
    const number = String(payload?.processo?.numero_cnj ?? "")
    if (!externalId || !number) return Response.json({ ok: true, matched: 0 })
    const work = handleNewProcess(admin, "escavador", externalId, number, { court: payload?.processo?.tribunal?.sigla ?? payload?.processo?.tribunal ?? null, startedAt: payload?.processo?.data_inicio ?? null })
      .then((r) => console.log("escavador-webhook novo_processo", JSON.stringify(r)))
      .catch((e) => console.error("escavador-webhook novo_processo", e instanceof Error ? e.message : String(e)))
    const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime
    if (runtime) runtime.waitUntil(work)
    else await work
    return Response.json({ ok: true, accepted: true })
  }
  const numbers = new Set<string>()
  for (const m of raw.matchAll(CNJ_RE)) numbers.add(m.slice(1).join(""))
  if (!numbers.size) return Response.json({ ok: true, matched: 0 })

  const variants = [...numbers].slice(0, 50).flatMap((d) => [d, formatCnj(d)])
  const { data: cases } = await admin.from("legal_cases").select("id,metadata").in("process_number", variants).eq("status", "active")
  for (const c of cases || []) {
    const monitor = { ...((c.metadata as Record<string, unknown>)?.monitor as Record<string, unknown> || {}), escavador_pending: true, escavador_notified_at: new Date().toISOString() }
    await admin.from("legal_cases").update({ metadata: { ...(c.metadata || {}), monitor } }).eq("id", c.id)
  }
  return Response.json({ ok: true, matched: cases?.length || 0 })
})
