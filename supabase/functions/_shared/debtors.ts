// Monitoramento de devedores: um monitoramento de "novos processos" no provedor por CNPJ,
// compartilhado por todos os usuários que acompanham aquele devedor. Quando o provedor avisa
// (escavador-webhook), buscamos a capa do processo com a nossa chave, classificamos e avisamos
// cada usuário (app, PWA e e-mail do resumo diário).

import { classifyProcess, formatCnpj, KIND_LABEL, kindPriority, litigationProvider, type CompanyProcess } from "./companyRisk.ts"
import { formatCnj, onlyDigits } from "./cnj.ts"

// deno-lint-ignore no-explicit-any
type Any = any

export const LIMITS = {
  paying: { dossiersPer30d: 10, monitored: 50 },
  trial: { dossiersPer30d: 1, monitored: 3 },
}

export function planOf(profile: Any): "paying" | "trial" | null {
  if (!profile) return null
  const now = Date.now()
  const status = String(profile.subscription_status || "").toLowerCase()
  const premiumUntil = profile.premium_until ? new Date(profile.premium_until).getTime() : 0
  if (profile.is_premium === true || status === "active" || status === "premium" || premiumUntil > now) return "paying"
  const trialEndsAt = profile.trial_ends_at ? new Date(profile.trial_ends_at).getTime() : 0
  return trialEndsAt > now ? "trial" : null
}

export async function userPlan(admin: Any, userId: string) {
  const { data } = await admin.from("profiles").select("id,is_premium,subscription_status,premium_until,trial_ends_at").eq("id", userId).maybeSingle()
  return planOf(data)
}

/** Garante o monitoramento no provedor para o CNPJ (um por CNPJ). */
export async function ensureProviderMonitor(admin: Any, cnpj: string, userId: string | null) {
  const provider = litigationProvider()
  const { data: existing } = await admin.from("debtor_provider_monitors").select("cnpj,status,external_id").eq("cnpj", cnpj).maybeSingle()
  if (existing?.status === "active" && existing.external_id) return { ok: true }
  const created = await provider.createNewProcessMonitor(cnpj)
  if (created.credits > 0) await admin.from("provider_usage").insert({ user_id: userId, provider: provider.name, route: "monitoramentos/novos-processos", credits_cents: Math.round(created.credits) })
  await admin.from("debtor_provider_monitors").upsert({
    cnpj,
    provider: provider.name,
    external_id: created.externalId || existing?.external_id || null,
    status: created.ok ? "active" : "failed",
    last_error: created.ok ? null : created.error || "erro",
    updated_at: new Date().toISOString(),
  }, { onConflict: "cnpj" })
  return { ok: created.ok, error: created.error }
}

/** Remove o monitoramento no provedor quando ninguém mais acompanha o CNPJ. */
export async function releaseProviderMonitor(admin: Any, cnpj: string) {
  const { count } = await admin.from("monitored_debtors").select("id", { count: "exact", head: true }).eq("cnpj", cnpj).eq("active", true)
  if ((count || 0) > 0) return false
  const { data: monitor } = await admin.from("debtor_provider_monitors").select("external_id,status").eq("cnpj", cnpj).maybeSingle()
  if (!monitor || monitor.status === "removed") return false
  const removed = monitor.external_id ? await litigationProvider().deleteMonitor(monitor.external_id) : true
  await admin.from("debtor_provider_monitors").update({ status: removed ? "removed" : monitor.status, last_error: removed ? null : "delete_failed", updated_at: new Date().toISOString() }).eq("cnpj", cnpj)
  return removed
}

/** Callback de novo processo vindo do provedor. */
export async function handleNewProcess(admin: Any, providerName: string, externalId: string, processNumber: string, hint: { court?: string | null; startedAt?: string | null }) {
  const { data: monitor } = await admin.from("debtor_provider_monitors").select("cnpj,status").eq("provider", providerName).eq("external_id", externalId).maybeSingle()
  if (!monitor?.cnpj) return { matched: false }
  const cnpj = monitor.cnpj as string
  const digits = onlyDigits(processNumber)
  if (digits.length !== 20) return { matched: false }
  const number = formatCnj(digits)

  const { data: already } = await admin.from("debtor_events").select("id").eq("cnpj", cnpj).eq("process_number", number).maybeSingle()
  if (already) return { matched: true, duplicate: true }

  const { process, credits } = await litigationProvider().getProcess(number, cnpj)
  if (credits > 0) await admin.from("provider_usage").insert({ user_id: null, provider: providerName, route: "processos/capa-devedor", credits_cents: Math.round(credits) })
  const p: CompanyProcess = process || { number, startedAt: hint.startedAt || null, court: hint.court || null, className: null, subjects: [], value: null, active: true, polo: null, url: null }
  const kind = classifyProcess(p)
  const { data: event, error } = await admin.from("debtor_events").insert({
    cnpj,
    process_number: number,
    kind,
    polo: p.polo,
    court: p.court,
    class_name: p.className,
    claim_value: p.value,
    started_at: p.startedAt ? String(p.startedAt).slice(0, 10) : null,
    link: p.url,
    source: providerName,
  }).select("id").single()
  if (error) return { matched: true, error: error.message }

  const { data: followers } = await admin.from("monitored_debtors").select("id,user_id,company_name,label").eq("cnpj", cnpj).eq("active", true)
  const priority = kindPriority(kind, p.polo)
  const role = p.polo === "passivo" ? "contra a empresa" : p.polo === "ativo" ? "movido pela empresa" : "envolvendo a empresa"
  const value = p.value ? ` · valor da causa ${p.value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}` : ""
  for (const f of followers || []) {
    const name = f.company_name || formatCnpj(cnpj)
    const title = kind === "outro" ? `Devedor: novo processo ${role} — ${name}` : `Devedor: ${KIND_LABEL[kind].toLowerCase()} — ${name}`
    await admin.from("automation_notifications").insert({
      user_id: f.user_id,
      type: "debtor_alert",
      priority,
      title: title.slice(0, 200),
      message: [
        `${number}${p.court ? ` · ${p.court}` : ""}${value}`,
        p.className ? `Classe: ${p.className}` : null,
        kind === "recuperacao_judicial" || kind === "falencia"
          ? "Pode ser hora de habilitar o crédito e rever a estratégia de cobrança."
          : kind === "execucao_fiscal" || kind === "cobranca"
            ? "Outro credor está cobrando: considere agir antes que o patrimônio seja penhorado."
            : null,
        f.label ? `Sua nota: ${f.label}` : null,
      ].filter(Boolean).join("\n"),
      action_url: "/dashboard/devedores",
      metadata: { source: providerName, cnpj, process_number: number, kind, polo: p.polo, link: p.url, debtor_event_id: event.id },
      status: "pending",
    })
    await admin.from("monitored_debtors").update({ last_event_at: new Date().toISOString() }).eq("id", f.id)
  }
  return { matched: true, kind, notified: followers?.length || 0 }
}

/** Rotina diária: desliga devedores de contas sem plano e refaz monitoramentos que falharam. */
export async function maintainDebtorMonitors(admin: Any) {
  const { data: rows } = await admin.from("monitored_debtors").select("id,user_id,cnpj").eq("active", true).limit(5000)
  const users = [...new Set((rows || []).map((r: Any) => r.user_id))]
  const plans = new Map<string, string | null>()
  for (let i = 0; i < users.length; i += 200) {
    const { data } = await admin.from("profiles").select("id,is_premium,subscription_status,premium_until,trial_ends_at").in("id", users.slice(i, i + 200))
    for (const p of data || []) plans.set(p.id, planOf(p))
  }
  const lapsed = (rows || []).filter((r: Any) => !plans.get(r.user_id))
  const touched = new Set<string>()
  for (const r of lapsed) {
    await admin.from("monitored_debtors").update({ active: false }).eq("id", r.id)
    touched.add(r.cnpj)
  }
  let released = 0
  for (const cnpj of touched) if (await releaseProviderMonitor(admin, cnpj)) released++

  const { data: failed } = await admin.from("debtor_provider_monitors").select("cnpj").eq("status", "failed").limit(20)
  let retried = 0
  for (const m of failed || []) {
    const { count } = await admin.from("monitored_debtors").select("id", { count: "exact", head: true }).eq("cnpj", m.cnpj).eq("active", true)
    if (!count) continue
    if ((await ensureProviderMonitor(admin, m.cnpj, null)).ok) retried++
  }
  return { active: (rows || []).length - lapsed.length, deactivated: lapsed.length, released, retried }
}
