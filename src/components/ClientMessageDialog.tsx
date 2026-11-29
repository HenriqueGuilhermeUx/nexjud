import { useEffect, useState } from "react"
import { Copy, Loader2, Mail, MessageCircle, RefreshCw, X } from "lucide-react"
import { invokeFunction } from "@/lib/invokeFunction"
import { mailtoUrl, whatsappUrl } from "@/lib/calendarLinks"

// Mensagem para o cliente: a IA escreve em linguagem simples, o advogado revisa e envia.
// Nada é enviado automaticamente.

export type ClientMessageSource = { intimationId?: string; noticeId?: string; caseId?: string | null; clientName?: string | null; label?: string }

type Result = { message: string; subject: string; clientAction: string | null; clientName: string | null }

export default function ClientMessageDialog({ source, onClose }: { source: ClientMessageSource; onClose: () => void }) {
  const [clientName, setClientName] = useState(source.clientName || "")
  const [tone, setTone] = useState<"simples" | "formal">("simples")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [result, setResult] = useState<Result | null>(null)
  const [text, setText] = useState("")
  const [copied, setCopied] = useState(false)

  async function generate() {
    setBusy(true); setError(""); setCopied(false)
    const { data, error } = await invokeFunction<Result>("client-update", {
      intimationId: source.intimationId,
      noticeId: source.noticeId,
      caseId: source.caseId || undefined,
      clientName: clientName.trim() || undefined,
      tone,
    })
    setBusy(false)
    if (error || !data) { setError(error || "Não foi possível escrever a mensagem."); return }
    setResult(data)
    setText(data.message)
  }

  useEffect(() => { void generate() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function copy() {
    await navigator.clipboard.writeText(text)
    setCopied(true)
  }

  return <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-3" role="dialog" aria-modal="true" aria-label="Mensagem para o cliente">
    <div className="w-full max-w-xl rounded-2xl border border-[#2a2a35] bg-[#111118] p-5 space-y-4 max-h-[92vh] overflow-y-auto">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-widest text-primary font-bold">Mensagem para o cliente</p>
          <p className="text-sm text-gray-400">{source.label || "Revise antes de enviar. Nada é enviado sem você."}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Fechar" className="text-gray-400 hover:text-white"><X size={20} /></button>
      </div>

      <div className="grid sm:grid-cols-[1fr_auto] gap-2">
        <input value={clientName} onChange={e => setClientName(e.target.value)} placeholder="Nome do cliente (opcional)" className="rounded-xl bg-[#0f0f15] border border-[#2a2a35] px-3 py-2 text-sm" />
        <div className="flex gap-1">
          {(["simples", "formal"] as const).map(t => <button key={t} type="button" onClick={() => setTone(t)} className={`rounded-xl border px-3 py-2 text-xs font-semibold ${tone === t ? "border-primary bg-primary/15 text-white" : "border-[#2a2a35] text-gray-400"}`}>{t === "simples" ? "Próximo" : "Formal"}</button>)}
        </div>
      </div>

      {busy ? <p className="flex items-center gap-2 text-sm text-gray-300"><Loader2 className="animate-spin" size={16} /> Escrevendo em linguagem simples…</p> : null}
      {error ? <p role="alert" className="text-sm text-amber-200">{error}</p> : null}
      {result ? <>
        <textarea value={text} onChange={e => setText(e.target.value)} rows={11} className="w-full rounded-xl bg-[#0f0f15] border border-[#2a2a35] p-3 text-sm leading-6" />
        {result.clientAction ? <p className="text-xs text-amber-200">O cliente precisa: {result.clientAction}</p> : null}
        <div className="flex flex-wrap gap-2">
          <a href={whatsappUrl(text)} target="_blank" rel="noopener noreferrer" className="rounded-xl bg-[#1fa855] px-4 py-2 text-sm font-semibold text-white inline-flex items-center gap-2"><MessageCircle size={16} /> WhatsApp</a>
          <a href={mailtoUrl(result.subject, text)} className="rounded-xl border border-[#2a2a35] px-4 py-2 text-sm font-semibold inline-flex items-center gap-2"><Mail size={16} /> E-mail</a>
          <button type="button" onClick={() => { void copy() }} className="rounded-xl border border-[#2a2a35] px-4 py-2 text-sm font-semibold inline-flex items-center gap-2"><Copy size={16} /> {copied ? "Copiado" : "Copiar"}</button>
          <button type="button" disabled={busy} onClick={() => { void generate() }} className="rounded-xl border border-[#2a2a35] px-4 py-2 text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"><RefreshCw size={16} /> Reescrever</button>
        </div>
      </> : null}
      <p className="text-[11px] text-gray-500">A mensagem não promete resultado e não informa datas de prazo ao cliente. Confira os fatos antes de enviar.</p>
    </div>
  </div>
}
