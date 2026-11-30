import { useEffect, useState } from "react"
import { AlertTriangle, Bell, ExternalLink, Loader2, Search, Trash2 } from "lucide-react"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/context/AuthContext"
import { invokeFunction } from "@/lib/invokeFunction"
import { formatCnpjInput, KIND_TEXT, RISK_TEXT, type DebtorEvent, type DebtorListResponse, type DossierResponse, type DossierView } from "@/lib/companyDossier"

// "Antes de processar, veja se a empresa paga" + monitoramento de devedores.
// Dados: Edge Functions cnpj-dossier e debtor-monitor (fonte de processos trocável no servidor).

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })
const br = (iso?: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "")

const card = "rounded-2xl border border-[#2a2a35] bg-[#111118] p-5 space-y-4"
const input = "rounded-xl bg-[#0f0f15] border border-[#2a2a35] px-3 py-2 text-sm"

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return <div className="rounded-xl border border-[#2a2a35] bg-[#0f0f15] p-3">
    <p className="text-xs text-gray-400">{label}</p>
    <p className="text-lg font-bold">{value}</p>
    {hint && <p className="text-xs text-gray-500">{hint}</p>}
  </div>
}

function DossierCard({ d, monitored, onMonitor, busy }: { d: DossierView; monitored: boolean; onMonitor: () => void; busy: boolean }) {
  const risk = RISK_TEXT[d.risk.level]
  const max = Math.max(1, ...d.growth.byYear.map(y => y.count))
  return <section className={card} aria-label="Dossiê da empresa">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-xl font-semibold">{d.company.name || formatCnpjInput(d.cnpj)}</h2>
        <p className="text-sm text-gray-400">{[formatCnpjInput(d.cnpj), d.registry?.status ? `Receita: ${d.registry.status}` : null, d.registry?.city && d.registry?.uf ? `${d.registry.city}/${d.registry.uf}` : null, d.registry?.openedAt ? `aberta em ${br(d.registry.openedAt)}` : null].filter(Boolean).join(" · ")}</p>
      </div>
      <span className={`rounded-full px-3 py-1 text-sm font-bold ${risk.tone}`}>{risk.label}</span>
    </div>

    <ul className="space-y-1 text-sm">
      {d.risk.reasons.map(r => <li key={r} className="flex gap-2"><AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-300" />{r}</li>)}
    </ul>

    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      <Stat label="Processos como ré" value={String(d.asDefendant.count)} hint={`${d.asDefendant.active} ativos`} />
      <Stat label="Valor em discussão (ativos)" value={d.asDefendant.value ? brl(d.asDefendant.value) : "—"} hint="soma do valor da causa" />
      <Stat label="Execuções fiscais" value={String(d.fiscal.count)} hint={`${d.fiscal.active} ativas${d.fiscal.value ? ` · ${brl(d.fiscal.value)}` : ""}`} />
      <Stat label="Cobranças de outros credores" value={String(d.collections.count)} hint={`${d.collections.active} ativas${d.collections.value ? ` · ${brl(d.collections.value)}` : ""}`} />
      <Stat label="Trabalhistas" value={String(d.labor.count)} hint={`${d.labor.active} ativas`} />
      <Stat label="Recuperação judicial / falência" value={d.insolvency.length ? String(d.insolvency.length) : "Nenhuma"} />
      <Stat label="Novos processos (12 meses)" value={String(d.growth.last12)} hint={d.growth.changePct === null ? "sem base de comparação" : `${d.growth.changePct > 0 ? "+" : ""}${d.growth.changePct}% sobre os 12 meses anteriores`} />
      <Stat label="Como autora" value={String(d.asPlaintiff.count)} />
    </div>

    <div>
      <p className="text-sm font-semibold mb-2">Novos processos contra a empresa por ano</p>
      <div className="flex items-end gap-3 h-24" role="img" aria-label={d.growth.byYear.map(y => `${y.year}: ${y.count}`).join(", ")}>
        {d.growth.byYear.map(y => <div key={y.year} className="flex-1 flex flex-col items-center gap-1">
          <span className="text-xs text-gray-300">{y.count}</span>
          <div className="w-full rounded-t bg-primary/70" style={{ height: `${Math.max(4, (y.count / max) * 64)}px` }} />
          <span className="text-xs text-gray-500">{y.year}</span>
        </div>)}
      </div>
    </div>

    {d.insolvency.length > 0 && <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm space-y-1">
      <p className="font-semibold text-red-200">Recuperação judicial / falência</p>
      {d.insolvency.map(i => <p key={i.number}>{KIND_TEXT[i.kind]} · {i.number}{i.court ? ` · ${i.court}` : ""}{i.startedAt ? ` · desde ${br(i.startedAt)}` : ""} {i.url && <a href={i.url} target="_blank" rel="noreferrer" className="text-primary inline-flex items-center gap-1">tribunal <ExternalLink size={12} /></a>}</p>)}
    </div>}

    {d.recent.length > 0 && <div>
      <p className="text-sm font-semibold mb-2">Processos mais recentes contra a empresa</p>
      <div className="divide-y divide-[#2a2a35] rounded-xl border border-[#2a2a35] bg-[#0f0f15] text-sm">
        {d.recent.map(p => <div key={p.number} className="p-3 flex flex-wrap justify-between gap-2">
          <div className="min-w-0">
            <p className="font-medium">{p.number}</p>
            <p className="text-xs text-gray-400">{[KIND_TEXT[p.kind], p.className, p.court, p.startedAt ? br(p.startedAt) : null].filter(Boolean).join(" · ")}</p>
          </div>
          <span className="text-xs text-gray-300">{p.value ? brl(p.value) : ""}{p.active === false ? " · arquivado" : ""}</span>
        </div>)}
      </div>
    </div>}

    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-gray-500 max-w-2xl">
        {d.truncated ? `Análise dos ${d.analyzed} processos mais recentes de ${d.company.totalProcesses}. ` : `${d.analyzed} processos analisados. `}
        Fonte: tribunais (via {d.provider === "escavador" ? "Escavador" : d.provider}) e Receita Federal; atualizado em {br(d.generatedAt)}. Sinal indicativo: confirme nos autos antes de decidir.
      </p>
      <button type="button" disabled={monitored || busy} onClick={onMonitor} className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white inline-flex items-center gap-2 disabled:opacity-60">
        {busy ? <Loader2 size={16} className="animate-spin" /> : <Bell size={16} />} {monitored ? "Já monitorado" : "Monitorar este devedor"}
      </button>
    </div>
  </section>
}

export default function Debtors() {
  const { user } = useAuth()
  const [cnpj, setCnpj] = useState("")
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState("")
  const [result, setResult] = useState<DossierResponse | null>(null)
  const [history, setHistory] = useState<{ cnpj: string; company_name: string | null; risk_level: string | null; updated_at: string }[]>([])
  const [debtors, setDebtors] = useState<DebtorListResponse | null>(null)
  const [label, setLabel] = useState("")
  const [newDebtor, setNewDebtor] = useState("")
  const [busy, setBusy] = useState(false)

  async function loadHistory() {
    if (!user?.id) return
    const { data } = await supabase.from("cnpj_dossier_requests").select("cnpj,company_name,risk_level,updated_at").eq("user_id", user.id).order("updated_at", { ascending: false }).limit(20)
    setHistory(data || [])
  }
  async function loadDebtors() {
    const { data } = await invokeFunction<DebtorListResponse>("debtor-monitor", { action: "list" })
    if (data) setDebtors(data)
  }
  useEffect(() => { void loadHistory(); void loadDebtors() }, [user?.id])

  async function search(value = cnpj) {
    setMessage("")
    setLoading(true)
    const { data, error } = await invokeFunction<DossierResponse>("cnpj-dossier", { cnpj: value }, "Não foi possível montar o dossiê agora. Tente de novo em instantes.")
    setLoading(false)
    if (error) { setMessage(error); return }
    setResult(data)
    void loadHistory()
  }

  async function addDebtor(value: string, note = "") {
    setBusy(true)
    setMessage("")
    const { data, error } = await invokeFunction<DebtorListResponse & { warning?: string }>("debtor-monitor", { action: "add", cnpj: value, label: note })
    setBusy(false)
    if (error) { setMessage(error); return }
    if (data) {
      setDebtors(data)
      if (data.warning) setMessage(data.warning)
      if (result && result.dossier.cnpj === value.replace(/\D/g, "")) setResult({ ...result, monitored: true })
    }
    setNewDebtor("")
    setLabel("")
  }

  async function removeDebtor(id: string) {
    const { data, error } = await invokeFunction<DebtorListResponse>("debtor-monitor", { action: "remove", id })
    if (error) setMessage(error)
    if (data) setDebtors(data)
  }

  const eventsByCnpj = new Map<string, DebtorEvent[]>()
  for (const e of debtors?.events || []) eventsByCnpj.set(e.cnpj, [...(eventsByCnpj.get(e.cnpj) || []), e])

  return <div className="max-w-6xl mx-auto px-4 py-8 space-y-6">
    <header className="space-y-2">
      <p className="text-xs uppercase tracking-widest text-primary font-bold">NexJud · Devedores</p>
      <h1 className="text-3xl font-bold">Antes de processar, veja se a empresa paga</h1>
      <p className="text-gray-400 max-w-3xl">Digite o CNPJ: mostramos os processos contra a empresa, quanto ela já deve em juízo, execuções fiscais, ações trabalhistas, recuperação judicial ou falência e se os processos estão crescendo. Depois, monitore o devedor e receba alerta de cada processo novo.</p>
    </header>

    <section className={card} aria-label="Consultar CNPJ">
      <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); void search() }}>
        <input value={cnpj} onChange={e => setCnpj(formatCnpjInput(e.target.value))} placeholder="00.000.000/0000-00" inputMode="numeric" aria-label="CNPJ da empresa" className={`${input} w-64`} />
        <button type="submit" disabled={loading} className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white inline-flex items-center gap-2 disabled:opacity-60">
          {loading ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />} {loading ? "Consultando tribunais…" : "Ver dossiê"}
        </button>
      </form>
      {message && <p role="status" className="text-sm text-amber-200">{message}</p>}
      {result?.usage && <p className="text-xs text-gray-500">{result.usage.used} de {result.usage.limit} dossiês nos últimos 30 dias{result.fromCache ? " · resultado de até 30 dias atrás (sem custo extra)" : ""}.</p>}
      {history.length > 0 && <div className="flex flex-wrap gap-2">
        {history.map(h => <button key={h.cnpj} type="button" onClick={() => { setCnpj(formatCnpjInput(h.cnpj)); void search(h.cnpj) }} className="rounded-full border border-[#2a2a35] px-3 py-1 text-xs hover:border-primary">
          {h.company_name || formatCnpjInput(h.cnpj)}{h.risk_level ? ` · ${RISK_TEXT[h.risk_level as keyof typeof RISK_TEXT]?.short || h.risk_level}` : ""}
        </button>)}
      </div>}
    </section>

    {result && <DossierCard d={result.dossier} monitored={result.monitored} busy={busy} onMonitor={() => { void addDebtor(result.dossier.cnpj) }} />}

    <section className={card} aria-label="Devedores monitorados">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Devedores monitorados</h2>
          <p className="text-sm text-gray-400">Avisamos no app e no e-mail do dia quando surgir processo novo: execução fiscal, cobrança de outro credor, recuperação judicial ou falência.</p>
        </div>
        {debtors && <span className="text-xs text-gray-400">{debtors.used} de {debtors.limit}</span>}
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); void addDebtor(newDebtor, label) }}>
        <input value={newDebtor} onChange={e => setNewDebtor(formatCnpjInput(e.target.value))} placeholder="CNPJ do devedor" inputMode="numeric" aria-label="CNPJ do devedor" className={`${input} w-56`} />
        <input value={label} onChange={e => setLabel(e.target.value)} placeholder="Nota (ex.: cliente Maria, contrato 2024)" maxLength={120} aria-label="Nota sobre o devedor" className={`${input} flex-1 min-w-48`} />
        <button type="submit" disabled={busy} className="rounded-xl border border-primary/60 px-4 py-2 text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60">{busy ? <Loader2 size={16} className="animate-spin" /> : <Bell size={16} />} Monitorar</button>
      </form>
      {!debtors ? <p className="text-sm text-gray-400">Carregando…</p> : debtors.debtors.length === 0 ? <p className="text-sm text-gray-400">Nenhum devedor monitorado ainda.</p> :
        <div className="divide-y divide-[#2a2a35] rounded-xl border border-[#2a2a35] bg-[#0f0f15]">
          {debtors.debtors.map(d => {
            const events = eventsByCnpj.get(d.cnpj) || []
            return <article key={d.id} className="p-4 space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold">{d.company_name || formatCnpjInput(d.cnpj)}</p>
                  <p className="text-xs text-gray-400">{[formatCnpjInput(d.cnpj), d.label, d.monitorStatus === "failed" ? "monitoramento será refeito amanhã" : `desde ${br(d.created_at)}`].filter(Boolean).join(" · ")}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => { setCnpj(formatCnpjInput(d.cnpj)); void search(d.cnpj); window.scrollTo({ top: 0, behavior: "smooth" }) }} className="rounded-lg border border-[#2a2a35] px-3 py-1 text-xs">Ver dossiê</button>
                  <button type="button" aria-label={`Parar de monitorar ${d.company_name || d.cnpj}`} onClick={() => { void removeDebtor(d.id) }} className="text-gray-500 hover:text-red-300"><Trash2 size={16} /></button>
                </div>
              </div>
              {events.length === 0 ? <p className="text-xs text-gray-500">Nenhum processo novo desde que você começou a monitorar.</p> :
                <ul className="space-y-1 text-sm">{events.slice(0, 5).map(e => <li key={e.id} className="flex flex-wrap gap-2">
                  <span className={`rounded-full px-2 text-xs font-bold ${KIND_TEXT[e.kind] && (e.kind === "recuperacao_judicial" || e.kind === "falencia") ? "bg-red-500/20 text-red-200" : "bg-amber-500/20 text-amber-100"}`}>{KIND_TEXT[e.kind] || "Novo processo"}</span>
                  <span>{e.process_number}{e.court ? ` · ${e.court}` : ""} · {br(e.created_at)}{e.claim_value ? ` · ${brl(Number(e.claim_value))}` : ""}</span>
                  {e.link && <a href={e.link} target="_blank" rel="noreferrer" className="text-primary inline-flex items-center gap-1 text-xs">tribunal <ExternalLink size={12} /></a>}
                </li>)}</ul>}
            </article>
          })}
        </div>}
    </section>
  </div>
}
