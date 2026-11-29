import { useEffect, useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { CalendarPlus, Check, ChevronDown, ChevronUp, ExternalLink, Loader2, MessageCircle, Plus, RefreshCw, Trash2 } from "lucide-react"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/context/AuthContext"
import { invokeFunction } from "@/lib/invokeFunction"
import { daysUntil, downloadIcs, googleCalendarUrl } from "@/lib/calendarLinks"
import ClientMessageDialog, { type ClientMessageSource } from "@/components/ClientMessageDialog"

// Intimações publicadas no DJEN em nome das OABs do advogado, com o prazo já contado.
// A busca automática roda todo dia de manhã (case-monitor); o botão "Buscar agora" força.

type Oab = { id: string; uf: string; number: string; last_checked_at: string | null; last_error: string | null }
type Deadline = { label: string; days: number; unit: "uteis" | "corridos"; dueDate: string; publicationDate: string; basis: "texto" | "provavel"; alternatives: { label: string; days: number; unit: string; dueDate: string }[]; caveats: string[] }
type Intimation = {
  id: string; process_number: string | null; case_id: string | null; court: string | null; judging_body: string | null
  document_type: string | null; kind: string | null; available_date: string | null; text_excerpt: string | null; link: string | null
  deadline: Deadline | null; due_date: string | null; status: "open" | "done" | "dismissed"
}

const UFS = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ")
const br = (iso?: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "")
const onlyDigits = (v: string) => v.replace(/\D/g, "")

function dueBadge(iso: string | null) {
  if (!iso) return { text: "Sem prazo no texto", tone: "bg-[#2a2a35] text-gray-300" }
  const n = daysUntil(iso)
  if (n < 0) return { text: `Venceu em ${br(iso)}`, tone: "bg-red-500/20 text-red-200" }
  if (n === 0) return { text: "Vence hoje", tone: "bg-red-500/25 text-red-100" }
  if (n <= 3) return { text: `Vence em ${n} ${n === 1 ? "dia" : "dias"} · ${br(iso)}`, tone: "bg-amber-500/20 text-amber-100" }
  return { text: `Vence ${br(iso)} · em ${n} dias`, tone: "bg-primary/20 text-primary" }
}

export default function IntimationsPanel({ compact = false }: { compact?: boolean }) {
  const { user } = useAuth()
  const [oabs, setOabs] = useState<Oab[]>([])
  const [items, setItems] = useState<Intimation[]>([])
  const [trackedCases, setTrackedCases] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [uf, setUf] = useState("SP")
  const [number, setNumber] = useState("")
  const [message, setMessage] = useState("")
  const [open, setOpen] = useState<string | null>(null)
  const [client, setClient] = useState<ClientMessageSource | null>(null)
  const [showDone, setShowDone] = useState(false)

  async function load() {
    if (!user?.id) return
    setLoading(true)
    const [o, i, c] = await Promise.all([
      supabase.from("lawyer_oabs").select("id,uf,number,last_checked_at,last_error").eq("user_id", user.id).order("created_at"),
      supabase.from("oab_intimations").select("id,process_number,case_id,court,judging_body,document_type,kind,available_date,text_excerpt,link,deadline,due_date,status").eq("user_id", user.id).order("due_date", { ascending: true, nullsFirst: false }).order("available_date", { ascending: false }).limit(200),
      supabase.from("legal_cases").select("process_number").eq("user_id", user.id).limit(2000),
    ])
    setOabs((o.data as Oab[]) || [])
    setItems((i.data as Intimation[]) || [])
    setTrackedCases(new Set(((c.data as { process_number: string | null }[]) || []).map(x => onlyDigits(x.process_number || ""))))
    setLoading(false)
  }

  useEffect(() => { void load() }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  async function addOab() {
    const digits = onlyDigits(number).replace(/^0+/, "")
    if (!user?.id || !digits || digits.length > 8) { setMessage("Informe o número da OAB (só os números)."); return }
    if (oabs.length >= 5) { setMessage("Você pode acompanhar até 5 OABs."); return }
    const { error } = await supabase.from("lawyer_oabs").insert({ user_id: user.id, uf, number: digits })
    if (error) { setMessage(error.code === "23505" ? "Essa OAB já está cadastrada." : "Não foi possível cadastrar agora."); return }
    setNumber("")
    setMessage("OAB cadastrada. Buscando as intimações dos últimos 10 dias…")
    await load()
    await sync()
  }

  async function removeOab(id: string) {
    await supabase.from("lawyer_oabs").delete().eq("id", id)
    await load()
  }

  async function sync() {
    setSyncing(true)
    const { data, error } = await invokeFunction<{ inserted: number; message?: string; results: { skipped?: string }[] }>("oab-intimations", {})
    setSyncing(false)
    if (error) { setMessage(error); return }
    const allRecent = (data?.results || []).length > 0 && (data?.results || []).every(r => r.skipped === "recent")
    setMessage(data?.message || (allRecent ? "Já buscamos há poucos minutos. A lista abaixo está atualizada." : data?.inserted ? `${data.inserted} ${data.inserted === 1 ? "intimação nova" : "intimações novas"}.` : "Nenhuma intimação nova no DJEN."))
    await load()
  }

  async function setStatus(item: Intimation, status: Intimation["status"]) {
    const done_at = status === "open" ? null : new Date().toISOString()
    await supabase.from("oab_intimations").update({ status, done_at }).eq("id", item.id)
    await supabase.from("automation_notifications").update({ read_at: new Date().toISOString() }).eq("type", "intimation").eq("metadata->>intimation_id", item.id)
    setItems(list => list.map(i => i.id === item.id ? { ...i, status } : i))
  }

  async function track(item: Intimation) {
    if (!user?.id || !item.process_number) return
    const { data, error } = await supabase.from("legal_cases").insert({ user_id: user.id, title: `Processo ${item.process_number}`, process_number: item.process_number, court: item.court, status: "active", metadata: { source: "intimation" } }).select("id").maybeSingle()
    if (error) { setMessage("Não foi possível acompanhar este processo agora."); return }
    if (data?.id) await supabase.from("oab_intimations").update({ case_id: data.id }).eq("id", item.id)
    setMessage("Processo adicionado a Meus processos. A partir de agora avisamos tudo o que mudar nele.")
    await load()
  }

  const openItems = useMemo(() => items.filter(i => i.status === "open"), [items])
  const doneItems = useMemo(() => items.filter(i => i.status !== "open"), [items])
  const visible = compact ? openItems.slice(0, 5) : showDone ? doneItems : openItems

  return <section id="intimacoes" className="rounded-2xl border border-[#2a2a35] bg-[#111118] p-5 space-y-4" aria-label="Intimações e prazos">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-xl font-semibold">Intimações e prazos</h2>
        <p className="text-sm text-gray-400">Tudo o que sai no DJEN em nome da sua OAB, todo dia de manhã, com o prazo já contado em dias úteis.</p>
      </div>
      {oabs.length > 0 && <button type="button" disabled={syncing} onClick={() => { void sync() }} className="rounded-xl border border-primary/60 px-4 py-2 text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50">
        {syncing ? <Loader2 className="animate-spin" size={16} /> : <RefreshCw size={16} />} Buscar agora
      </button>}
    </div>

    <div className="flex flex-wrap items-center gap-2">
      {oabs.map(o => <span key={o.id} className="inline-flex items-center gap-2 rounded-full border border-[#2a2a35] px-3 py-1 text-xs">
        OAB {o.uf} {o.number}{o.last_checked_at ? ` · verificada ${new Date(o.last_checked_at).toLocaleDateString("pt-BR")}` : " · primeira busca pendente"}
        {!compact && <button type="button" aria-label={`Remover OAB ${o.uf} ${o.number}`} onClick={() => { void removeOab(o.id) }} className="text-gray-500 hover:text-red-300"><Trash2 size={12} /></button>}
      </span>)}
      {(!compact || oabs.length === 0) && oabs.length < 5 && <div className="flex gap-2">
        <select value={uf} onChange={e => setUf(e.target.value)} aria-label="UF da OAB" className="rounded-xl bg-[#0f0f15] border border-[#2a2a35] px-2 py-2 text-sm">{UFS.map(u => <option key={u}>{u}</option>)}</select>
        <input value={number} onChange={e => setNumber(e.target.value)} placeholder="Número da OAB" inputMode="numeric" className="w-36 rounded-xl bg-[#0f0f15] border border-[#2a2a35] px-3 py-2 text-sm" />
        <button type="button" onClick={() => { void addOab() }} className="rounded-xl bg-primary px-3 py-2 text-sm font-semibold text-white inline-flex items-center gap-1"><Plus size={14} /> {oabs.length ? "Adicionar OAB" : "Acompanhar minha OAB"}</button>
      </div>}
    </div>
    {message && <p role="status" className="text-sm text-amber-200">{message}</p>}

    {loading ? <p className="text-sm text-gray-400">Carregando intimações…</p> : oabs.length === 0 ? <p className="text-sm text-gray-400">Cadastre sua OAB (e as dos colegas do escritório, até 5) para receber as intimações e os prazos todo dia por e-mail.</p> : visible.length === 0 ? <p className="text-sm text-gray-400">{showDone ? "Nenhuma intimação concluída." : "Nenhuma intimação em aberto. Avisamos por e-mail assim que sair a próxima."}</p> :
      <div className="divide-y divide-[#2a2a35] rounded-xl border border-[#2a2a35] bg-[#0f0f15]">
        {visible.map(item => {
          const badge = dueBadge(item.due_date)
          const expanded = open === item.id
          const digits = onlyDigits(item.process_number || "")
          const title = `Prazo: ${item.deadline?.label || item.document_type || "intimação"} · ${item.process_number || ""}`
          const details = [`${item.document_type || "Intimação"} — ${item.judging_body || ""} (${item.court || ""})`, item.deadline ? `Prazo contado pelo NexJud: ${item.deadline.days} ${item.deadline.unit === "uteis" ? "dias úteis" : "dias corridos"}. Confirme no sistema do tribunal.` : ""].filter(Boolean).join("\n")
          return <article key={item.id} className="p-4 space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold">{item.document_type || "Intimação"}{item.process_number ? ` · ${item.process_number}` : ""}</p>
                <p className="text-xs text-gray-400">{[item.court, item.judging_body, item.available_date ? `disponibilizada em ${br(item.available_date)}` : ""].filter(Boolean).join(" · ")}</p>
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-bold ${badge.tone}`}>{badge.text}</span>
            </div>
            {item.deadline && <p className="text-sm text-gray-200">{item.deadline.basis === "texto" ? "Prazo escrito na publicação" : "Prazo provável"}: <strong>{item.deadline.label}</strong>, {item.deadline.days} {item.deadline.unit === "uteis" ? "dias úteis" : "dias corridos"} — até {br(item.deadline.dueDate)}.
              {item.deadline.alternatives?.length ? <span className="text-gray-400"> Também: {item.deadline.alternatives.map(a => `${a.label} até ${br(a.dueDate)}`).join("; ")}.</span> : null}</p>}
            <p className={`text-sm text-gray-300 whitespace-pre-line ${expanded ? "" : "line-clamp-2"}`}>{item.text_excerpt}</p>
            {expanded && item.deadline?.caveats?.length ? <ul className="text-xs text-gray-400 list-disc pl-5 space-y-1">{item.deadline.caveats.map(c => <li key={c}>{c}</li>)}</ul> : null}
            <div className="flex flex-wrap gap-3 text-xs pt-1">
              <button type="button" className="underline text-gray-300 inline-flex items-center gap-1" onClick={() => setOpen(expanded ? null : item.id)}>{expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}{expanded ? "Menos" : "Ler tudo"}</button>
              {item.due_date && <a className="underline text-primary inline-flex items-center gap-1" href={googleCalendarUrl({ title, date: item.due_date, details, url: item.link })} target="_blank" rel="noopener noreferrer"><CalendarPlus size={12} /> Google Agenda</a>}
              {item.due_date && <button type="button" className="underline text-primary" onClick={() => downloadIcs({ title, date: item.due_date!, details, url: item.link }, item.id)}>Outlook / iPhone (.ics)</button>}
              {item.link && <a className="underline text-primary inline-flex items-center gap-1" href={item.link} target="_blank" rel="noopener noreferrer">Ver no tribunal <ExternalLink size={12} /></a>}
              <button type="button" className="underline text-primary inline-flex items-center gap-1" onClick={() => setClient({ intimationId: item.id, caseId: item.case_id, label: `${item.document_type || "Intimação"} · ${item.process_number || ""}` })}><MessageCircle size={12} /> Mensagem para o cliente</button>
              {digits.length === 20 && (trackedCases.has(digits)
                ? <Link className="underline text-primary" to={`/dashboard/decision-intelligence?cnj=${digits}`}>Estratégia do caso</Link>
                : <button type="button" className="underline text-primary" onClick={() => { void track(item) }}>Acompanhar este processo</button>)}
              {item.status === "open"
                ? <><button type="button" className="underline text-green-300 inline-flex items-center gap-1" onClick={() => { void setStatus(item, "done") }}><Check size={12} /> Cumprida</button>
                  <button type="button" className="underline text-gray-500" onClick={() => { void setStatus(item, "dismissed") }}>Não é comigo</button></>
                : <button type="button" className="underline text-gray-400" onClick={() => { void setStatus(item, "open") }}>Reabrir</button>}
            </div>
          </article>
        })}
      </div>}

    <div className="flex flex-wrap justify-between gap-2 text-xs text-gray-500">
      <p>Contamos dias úteis a partir da publicação (1º dia útil após a disponibilização), pulando feriados nacionais e o recesso de 20/12 a 20/1. Feriados locais não entram: a data real pode ser depois, nunca antes. Confirme sempre no tribunal.</p>
      {compact ? (openItems.length > 5 ? <Link to="/dashboard/intimacoes" className="underline text-primary">Ver todas ({openItems.length})</Link> : null)
        : <button type="button" className="underline text-gray-400" onClick={() => setShowDone(v => !v)}>{showDone ? `Ver em aberto (${openItems.length})` : `Ver concluídas (${doneItems.length})`}</button>}
    </div>
    {client && <ClientMessageDialog source={client} onClose={() => setClient(null)} />}
  </section>
}
