// Alerta "saiu decisão" — aviso imediato (app + e-mail) quando sai sentença,
// acórdão ou decisão num processo monitorado, além do resumo diário do DJEN.
//
// O case-monitor já criava uma notificação genérica (process_movement) para
// qualquer novidade e só enviava e-mail no resumo diário. Para decisão, o
// caminho é outro: notificação `decision_alert` (prioridade crítica) + e-mail
// imediato via Resend. Se o e-mail imediato falhar, a notificação fica
// pendente e o resumo diário a inclui (o digest lista o tipo decision_alert).
// Puro no essencial (sem imports): os helpers são testados pelo vitest; o
// envio recebe o cliente Supabase como `any` para não importar o SDK aqui.

// deno-lint-ignore no-explicit-any
type Any = any

export type DecisionAlertKind = "sentenca" | "acordao" | "decisao"

/** Só decisão final/interlocutória com conteúdo decisório dispara o alerta imediato. Despacho e expediente seguem o fluxo normal. */
export function isDecisionAlertKind(kind: string | null | undefined): kind is DecisionAlertKind {
  return kind === "sentenca" || kind === "acordao" || kind === "decisao"
}

export function decisionAlertKindLabel(kind: DecisionAlertKind): string {
  return kind === "sentenca" ? "Sentença" : kind === "acordao" ? "Acórdão" : "Decisão"
}

export function decisionAlertFingerprint(caseId: string, publicationId: string): string {
  return `decision-alert:${caseId}:${publicationId}`
}

export function buildDecisionAlertSubject(caseTitle: string, kindLabel: string): string {
  return `${kindLabel} no processo ${caseTitle} — veja o próximo passo`
}

function escapeHtml(v: string): string {
  return String(v || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

export function buildDecisionAlertHtml(input: {
  firstName: string
  caseTitle: string
  cnj: string
  kindLabel: string
  date: string | null
  summary: string
  action: string
  deadline: string | null
  tribunalLink: string | null
  appUrl: string
}): string {
  const { firstName, caseTitle, cnj, kindLabel, date, summary, action, deadline, tribunalLink, appUrl } = input
  return `<div style="font-family:Arial,sans-serif;max-width:620px;margin:0 auto;padding:24px">
    <p style="font-size:13px;color:#dc2626;font-weight:700;letter-spacing:1px">NEXJUD · SAIU ${escapeHtml(kindLabel.toUpperCase())}</p>
    <h1 style="font-size:20px;color:#111;margin:6px 0 4px">${escapeHtml(firstName)}, saiu ${escapeHtml(kindLabel.toLowerCase())} no seu processo</h1>
    <p style="font-size:14px;color:#333;margin:0 0 8px"><strong>${escapeHtml(caseTitle)}</strong> · ${escapeHtml(cnj)}${date ? ` · ${escapeHtml(date)}` : ""}</p>
    <p style="font-size:14px;color:#333;white-space:pre-line">${escapeHtml(summary)}</p>
    ${action ? `<p style="font-size:14px;color:#333"><strong>Próximo passo:</strong> ${escapeHtml(action)}</p>` : ""}
    ${deadline ? `<p style="font-size:14px;color:#b45309"><strong>Prazo:</strong> ${escapeHtml(deadline)} — confirme no sistema do tribunal.</p>` : `<p style="font-size:14px;color:#555">Prazo a confirmar — confira no tribunal.</p>`}
    <p style="margin-top:20px">${tribunalLink ? `<a href="${escapeHtml(tribunalLink)}" style="color:#6366f1">ver no tribunal</a> · ` : ""}<a href="${escapeHtml(appUrl)}" style="background:#6366f1;color:#fff;padding:12px 18px;border-radius:10px;text-decoration:none;font-weight:700">Abrir no NexJud</a></p>
    <p style="font-size:12px;color:#888;margin-top:24px">Aviso imediato do monitoramento do NexJud (DJEN/CNJ). O NexJud não prevê nem garante resultados.</p>
  </div>`
}

function envGet(name: string): string {
  try {
    const denoEnv = (globalThis as { Deno?: { env?: { get(n: string): string | undefined } } }).Deno?.env
    return denoEnv?.get(name) || ""
  } catch {
    return ""
  }
}

export type DecisionAlertInput = {
  userId: string
  caseId: string
  caseTitle: string
  cnj: string
  fingerprint: string
  kind: DecisionAlertKind
  date: string | null
  name: string
  summary: string
  action: string
  deadlineText: string | null
  dueDate: string | null
  link: string | null
  userEmail: string | null
  userName: string | null
}

export type DecisionAlertResult = { created: boolean; emailed: boolean; reason?: string }

/**
 * Cria a notificação `decision_alert` (sem duplicar: mesmo fingerprint não
 * alerta duas vezes) e envia o e-mail imediato. Devolve emailed=false quando
 * não há e-mail do usuário ou chave do Resend — nesse caso a notificação fica
 * pendente e o resumo diário a entrega.
 */
export async function sendDecisionAlert(admin: Any, input: DecisionAlertInput): Promise<DecisionAlertResult> {
  const kindLabel = decisionAlertKindLabel(input.kind)
  const alertFingerprint = decisionAlertFingerprint(input.caseId, input.fingerprint)

  const { data: existing } = await admin
    .from("automation_notifications")
    .select("id,metadata")
    .eq("user_id", input.userId)
    .eq("case_id", input.caseId)
    .eq("type", "decision_alert")
    .order("created_at", { ascending: false })
    .limit(50)
  if ((existing || []).some((n: Any) => n?.metadata?.fingerprint === alertFingerprint)) {
    return { created: false, emailed: false, reason: "duplicate" }
  }

  const title = `${input.caseTitle}: ${kindLabel}`.slice(0, 200)
  const message = [input.summary, input.action ? `Próximo passo: ${input.action}` : "", input.deadlineText ? `Prazo: ${input.deadlineText}` : "Prazo a confirmar — confira no tribunal."].filter(Boolean).join("\n")
  const { data: inserted, error: insErr } = await admin.from("automation_notifications").insert({
    user_id: input.userId,
    case_id: input.caseId,
    type: "decision_alert",
    priority: "critical",
    title,
    message,
    action_url: `/dashboard/decision-intelligence?cnj=${input.cnj.replace(/\D/g, "")}`,
    metadata: {
      fingerprint: alertFingerprint,
      source: "djen",
      link: input.link,
      process_number: input.cnj,
      date: input.date,
      decision_kind: input.kind,
      due_date: input.dueDate,
    },
    status: "pending",
  }).select("id").maybeSingle()
  if (insErr || !inserted?.id) return { created: false, emailed: false, reason: "notification_insert_failed" }

  const resendKey = envGet("RESEND_API_KEY") || await (async () => {
    const { data } = await admin.from("app_secrets").select("value").eq("name", "resend_api_key").maybeSingle()
    return data?.value || ""
  })()
  if (!resendKey || !input.userEmail) return { created: true, emailed: false, reason: "email_unavailable" }

  const from = envGet("DIGEST_FROM_EMAIL") || "NexJud <avisos@notify.nexjudsolucoes.com.br>"
  const firstName = String(input.userName || "").split(" ")[0] || "Olá"
  const html = buildDecisionAlertHtml({
    firstName,
    caseTitle: input.caseTitle,
    cnj: input.cnj,
    kindLabel,
    date: input.date,
    summary: input.summary,
    action: input.action,
    deadline: input.deadlineText,
    tribunalLink: input.link,
    appUrl: `https://nexjudsolucoes.com.br/dashboard/decision-intelligence?cnj=${input.cnj.replace(/\D/g, "")}`,
  })
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json", "Idempotency-Key": `decision-alert-${alertFingerprint}` },
      body: JSON.stringify({ from, to: [input.userEmail], subject: buildDecisionAlertSubject(input.caseTitle, kindLabel), html }),
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok) return { created: true, emailed: false, reason: `email_http_${response.status}` }
    await admin.from("automation_notifications").update({ status: "sent", sent_at: new Date().toISOString() }).eq("id", inserted.id)
    return { created: true, emailed: true }
  } catch {
    return { created: true, emailed: false, reason: "email_failed" }
  }
}
