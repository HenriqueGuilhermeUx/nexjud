// Intimações em nome do advogado: busca no DJEN pela OAB, calcula o prazo e avisa.
// Usado pelo case-monitor (todo dia de manhã) e pela função oab-intimations (botão "Buscar agora").

import { formatCnj, onlyDigits } from "./cnj.ts"
import { djenByOab, type DjenPublication } from "./djen.ts"
import { computeDeadline, describeDeadline, formatBrDate, type DeadlineInfo } from "./deadlines.ts"

// deno-lint-ignore no-explicit-any
type Any = any

export type OabRow = { id: string; user_id: string; uf: string; number: string; initialized_at: string | null; last_checked_at: string | null }

export type SyncSummary = { oab: string; found: number; inserted: number; notified: number; error?: string }

const iso = (d: Date) => d.toISOString().slice(0, 10)

/** Janela de busca: desde a última verificação (com 2 dias de folga), no máximo 10 dias. */
export function searchWindow(row: Pick<OabRow, "last_checked_at">, now = new Date()) {
  const maxBack = new Date(now.getTime() - 10 * 86_400_000)
  const last = row.last_checked_at ? new Date(new Date(row.last_checked_at).getTime() - 2 * 86_400_000) : maxBack
  const from = last < maxBack ? maxBack : last
  return { from: iso(from), to: iso(now) }
}

function excerpt(p: DjenPublication) {
  return p.text.slice(0, 4000)
}

function priorityFor(deadline: DeadlineInfo | null): "critical" | "high" | "normal" {
  if (!deadline) return "normal"
  const days = (new Date(`${deadline.dueDate}T23:59:59Z`).getTime() - Date.now()) / 86_400_000
  return days <= 5 ? "critical" : "high"
}

export async function syncOab(admin: Any, row: OabRow, options: { dryRun?: boolean } = {}): Promise<SyncSummary & { sample?: Any }> {
  const label = `${row.uf} ${row.number}`
  const window = searchWindow(row)
  const page = await djenByOab(row.uf, row.number, window.from, window.to)
  if (!page.ok) {
    if (!options.dryRun) await admin.from("lawyer_oabs").update({ last_error: page.error }).eq("id", row.id)
    return { oab: label, found: 0, inserted: 0, notified: 0, error: page.error }
  }
  if (options.dryRun) {
    // Só contagens: nenhum texto nem nome de parte sai do diagnóstico.
    const kinds: Record<string, number> = {}
    const bases: Record<string, number> = {}
    for (const p of page.items) {
      kinds[p.kind] = (kinds[p.kind] || 0) + 1
      const d = computeDeadline({ availableDate: p.date, text: p.text, kind: p.kind, court: p.court, judgingBody: p.judgingBody, className: p.className })
      const key = d ? d.basis : "sem_prazo"
      bases[key] = (bases[key] || 0) + 1
    }
    return { oab: label, found: page.items.length, inserted: 0, notified: 0, sample: { kinds, bases } }
  }

  const { data: cases } = await admin.from("legal_cases").select("id,title,process_number").eq("user_id", row.user_id).limit(2000)
  const caseByDigits = new Map<string, Any>()
  for (const c of cases || []) {
    const d = onlyDigits(c.process_number || "")
    if (d.length === 20) caseByDigits.set(d, c)
  }

  const rows = page.items.map((p) => {
    const deadline = computeDeadline({ availableDate: p.date, text: p.text, kind: p.kind, court: p.court, judgingBody: p.judgingBody, className: p.className, documentType: p.documentType })
    const digits = onlyDigits(p.processNumber || "")
    return {
      record: {
        user_id: row.user_id,
        oab_id: row.id,
        djen_id: p.id,
        process_number: digits.length === 20 ? formatCnj(digits) : p.processNumber,
        case_id: caseByDigits.get(digits)?.id ?? null,
        court: p.court,
        judging_body: p.judgingBody,
        class_name: p.className,
        document_type: p.documentType || p.communicationType,
        kind: p.kind,
        available_date: deadline?.availableDate ?? (p.date ? p.date.slice(0, 10) : null),
        text_excerpt: excerpt(p),
        link: p.link,
        deadline,
        due_date: deadline?.dueDate ?? null,
      },
      publication: p,
      deadline,
      digits,
    }
  })

  let inserted: Any[] = []
  if (rows.length) {
    const { data, error } = await admin
      .from("oab_intimations")
      .upsert(rows.map((r) => r.record), { onConflict: "user_id,djen_id", ignoreDuplicates: true })
      .select("id,djen_id")
    if (error) {
      await admin.from("lawyer_oabs").update({ last_error: "db" }).eq("id", row.id)
      return { oab: label, found: rows.length, inserted: 0, notified: 0, error: error.message }
    }
    inserted = data || []
  }

  // Na primeira busca de uma OAB, só avisa o que saiu nos últimos 3 dias (o resto fica na lista).
  const firstRun = !row.initialized_at
  const recentCut = iso(new Date(Date.now() - 3 * 86_400_000))
  let notified = 0
  for (const ins of inserted) {
    const r = rows.find((x) => x.record.djen_id === ins.djen_id)
    if (!r) continue
    const fingerprint = `djen:${r.publication.id}`
    const tracked = caseByDigits.get(r.digits)
    // Se o processo já é acompanhado e o monitor já avisou esta publicação, não avisa de novo.
    if (tracked) {
      const { data: known } = await admin.from("legal_process_movement_events").select("id").eq("user_id", row.user_id).eq("case_id", tracked.id).eq("fingerprint", fingerprint).maybeSingle()
      if (known) continue
    }
    const recent = Boolean(r.record.available_date && r.record.available_date >= recentCut)
    if (firstRun && !recent) continue
    const title = `Intimação · ${r.record.process_number || "processo"}${r.record.court ? ` · ${r.record.court}` : ""}`
    const lines = [
      [r.record.document_type, r.record.judging_body].filter(Boolean).join(" · "),
      r.deadline ? `Prazo: ${describeDeadline(r.deadline)}. Confirme no sistema do tribunal.` : `Publicada em ${formatBrDate(r.record.available_date)}. Sem prazo identificado no texto: confira no tribunal.`,
      r.publication.text.slice(0, 260) + (r.publication.text.length > 260 ? "…" : ""),
    ].filter(Boolean)
    await admin.from("automation_notifications").insert({
      user_id: row.user_id,
      case_id: tracked?.id ?? null,
      type: "intimation",
      priority: priorityFor(r.deadline),
      title: title.slice(0, 200),
      message: lines.join("\n"),
      action_url: "/dashboard/intimacoes",
      metadata: { source: "djen", link: r.record.link, process_number: r.record.process_number, date: r.record.available_date, due_date: r.record.due_date, intimation_id: ins.id },
      status: "pending",
    })
    if (tracked) {
      await admin.from("legal_process_movement_events").insert({
        user_id: row.user_id,
        case_id: tracked.id,
        process_number: r.record.process_number,
        movement_date: r.record.available_date ? new Date(`${r.record.available_date}T12:00:00Z`).toISOString() : null,
        movement_name: String(r.record.document_type || "Intimação").slice(0, 300),
        movement_payload: { source: "djen", link: r.record.link, text: r.record.text_excerpt, intimation_id: ins.id },
        fingerprint,
        impact_level: r.deadline ? "high" : "medium",
        impact_summary: r.deadline ? `Intimação com prazo ${describeDeadline(r.deadline)}.` : "Intimação publicada no DJEN.",
        notification_created: true,
        analyzed_at: new Date().toISOString(),
      })
    }
    notified++
  }

  const now = new Date().toISOString()
  await admin.from("lawyer_oabs").update({ last_checked_at: now, last_error: null, ...(firstRun ? { initialized_at: now } : {}) }).eq("id", row.id)
  return { oab: label, found: rows.length, inserted: inserted.length, notified }
}
