import { useEffect, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { BookOpen, FileUp, Loader2, ScanText, Trash2, Wand2 } from "lucide-react"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/context/AuthContext"
import { extractFileText, type ExtractedText } from "@/lib/fileText"
import { invokeFunction } from "@/lib/invokeFunction"
import { analysisToDraftContext, type CaseFileAnalysis as Analysis } from "@/intelligence/caseFileContext"

// Leitura dos autos: o advogado sobe o PDF do processo e recebe resumo, linha do tempo,
// pedidos, provas e pontos fortes e fracos de cada lado, com a página de cada item.
// O texto é extraído no navegador; guardamos só o resultado da leitura.

type Saved = { id: string; file_name: string | null; pages: number | null; created_at: string; case_id: string | null; result: Analysis }
type CaseOption = { id: string; title: string | null; process_number: string | null }

const page = (r: { pagina?: number | null }) => (r.pagina ? ` (p. ${r.pagina})` : "")

export default function CaseFileReader() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [cases, setCases] = useState<CaseOption[]>([])
  const [caseId, setCaseId] = useState(params.get("case") || "")
  const [side, setSide] = useState<"" | "autor" | "reu">("")
  const [file, setFile] = useState<File | null>(null)
  const [extracted, setExtracted] = useState<ExtractedText | null>(null)
  const [progress, setProgress] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [result, setResult] = useState<Analysis | null>(null)
  const [history, setHistory] = useState<Saved[]>([])

  async function loadHistory() {
    if (!user?.id) return
    const [c, h] = await Promise.all([
      supabase.from("legal_cases").select("id,title,process_number").eq("user_id", user.id).neq("status", "archived").order("updated_at", { ascending: false }).limit(300),
      supabase.from("case_file_analyses").select("id,file_name,pages,created_at,case_id,result").eq("user_id", user.id).order("created_at", { ascending: false }).limit(20),
    ])
    setCases((c.data as CaseOption[]) || [])
    setHistory((h.data as Saved[]) || [])
  }
  useEffect(() => { void loadHistory() }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  async function read(chosen: File, ocr = false) {
    setBusy(true); setError(""); setResult(null)
    try {
      const data = await extractFileText(chosen, { ocr, ocrMaxPages: 30, onProgress: setProgress })
      setExtracted(data)
      if (data.scanned && !ocr) {
        setProgress("")
        setError("Este PDF parece escaneado (imagem). Use “Ler imagem (OCR)” para ler as primeiras 30 páginas, ou envie a versão com texto baixada do tribunal.")
        return
      }
      await analyze(chosen, data)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível ler o arquivo.")
    } finally {
      setBusy(false); setProgress("")
    }
  }

  async function analyze(chosen: File, data: ExtractedText) {
    setProgress(`Lendo ${data.pages} ${data.pages === 1 ? "página" : "páginas"} com a IA. Autos grandes levam até 2 minutos…`)
    const { data: response, error } = await invokeFunction<{ result: Analysis }>("case-file-analysis", {
      text: data.text,
      fileName: chosen.name,
      caseId: caseId || undefined,
      side: side || undefined,
    }, "A leitura não terminou agora. Tente de novo em instantes.")
    if (error || !response?.result) { setError(error || "A leitura não terminou."); return }
    setResult(response.result)
    await loadHistory()
  }

  function pick(f: File | null) {
    setFile(f); setExtracted(null); setResult(null); setError("")
    if (f) void read(f)
  }

  function sendToDraft() {
    if (!result) return
    const ctx = analysisToDraftContext(result, side)
    localStorage.setItem("nexjud_draft_context", JSON.stringify({ ...ctx, caseId: caseId || null, source: "leitura-autos" }))
    navigate("/dashboard/draft-generator")
  }

  async function remove(id: string) {
    await supabase.from("case_file_analyses").delete().eq("id", id)
    setHistory(list => list.filter(h => h.id !== id))
  }

  return <div className="max-w-6xl mx-auto px-4 py-8 space-y-6">
    <header className="space-y-2">
      <p className="text-xs uppercase tracking-widest text-primary font-bold">NexJud · Leitura dos autos</p>
      <h1 className="text-3xl font-bold">Suba os autos e receba o processo inteiro organizado</h1>
      <p className="text-gray-400 max-w-3xl">Resumo, linha do tempo, pedidos, provas, decisões e os pontos fortes e fracos de cada lado — com a página de cada item para você conferir. O PDF é lido no seu navegador; guardamos só o resultado.</p>
    </header>

    <section className="rounded-2xl border border-primary/40 bg-[#111118] p-5 space-y-4">
      <div className="grid md:grid-cols-3 gap-3">
        <label className="text-sm space-y-1"><span className="text-gray-400">Processo (opcional)</span>
          <select value={caseId} onChange={e => setCaseId(e.target.value)} className="w-full rounded-xl bg-[#0f0f15] border border-[#2a2a35] px-3 py-2">
            <option value="">Não vincular</option>
            {cases.map(c => <option key={c.id} value={c.id}>{c.title || c.process_number}</option>)}
          </select></label>
        <label className="text-sm space-y-1"><span className="text-gray-400">Você representa</span>
          <select value={side} onChange={e => setSide(e.target.value as "" | "autor" | "reu")} className="w-full rounded-xl bg-[#0f0f15] border border-[#2a2a35] px-3 py-2">
            <option value="">Não informar</option><option value="autor">O autor</option><option value="reu">O réu</option>
          </select></label>
        <label className="text-sm space-y-1"><span className="text-gray-400">Arquivo (PDF, DOCX ou TXT)</span>
          <span className={`flex items-center justify-center gap-2 rounded-xl border border-dashed px-3 py-2 cursor-pointer ${busy ? "opacity-50" : "border-primary/60 hover:bg-primary/10"}`}>
            <FileUp size={16} /> {file ? file.name.slice(0, 32) : "Escolher arquivo"}
            <input type="file" accept=".pdf,.docx,.txt,application/pdf" className="hidden" disabled={busy} onChange={e => pick(e.target.files?.[0] || null)} />
          </span></label>
      </div>
      {progress && <p className="text-sm text-gray-300 flex items-center gap-2"><Loader2 className="animate-spin" size={16} /> {progress}</p>}
      {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
      {extracted?.scanned && file && !result && <button type="button" disabled={busy} onClick={() => { void read(file, true) }} className="rounded-xl border border-primary/60 px-4 py-2 text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"><ScanText size={16} /> Ler imagem (OCR) das primeiras 30 páginas</button>}
    </section>

    {result && <AnalysisView a={result} onDraft={sendToDraft} />}

    {history.length > 0 && <section className="space-y-2">
      <h2 className="text-lg font-semibold">Leituras anteriores</h2>
      <div className="rounded-2xl border border-[#2a2a35] divide-y divide-[#2a2a35] bg-[#0f0f15]">
        {history.map(h => <div key={h.id} className="p-3 flex items-center justify-between gap-3 text-sm">
          <button type="button" className="text-left flex-1 min-w-0" onClick={() => { setResult(h.result); window.scrollTo({ top: 0, behavior: "smooth" }) }}>
            <span className="font-semibold truncate block">{h.file_name || "Autos"}</span>
            <span className="text-xs text-gray-400">{new Date(h.created_at).toLocaleString("pt-BR")}{h.pages ? ` · ${h.pages} páginas` : ""}</span>
          </button>
          <button type="button" aria-label="Apagar leitura" onClick={() => { void remove(h.id) }} className="text-gray-500 hover:text-red-300"><Trash2 size={14} /></button>
        </div>)}
      </div>
    </section>}
  </div>
}

function AnalysisView({ a, onDraft }: { a: Analysis; onDraft: () => void }) {
  return <section className="space-y-4" aria-label="Resultado da leitura">
    <div className="rounded-2xl border border-primary/30 bg-primary/5 p-5 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold flex items-center gap-2"><BookOpen size={20} className="text-primary" /> Resumo</h2>
        <button type="button" onClick={onDraft} className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white inline-flex items-center gap-2"><Wand2 size={16} /> Escrever a peça com esta leitura</button>
      </div>
      <p className="text-gray-200 whitespace-pre-line">{a.resumo}</p>
      <p className="text-sm text-gray-400">{[a.objeto && `Objeto: ${a.objeto}`, a.fase && `Fase: ${a.fase}`, a.valorDaCausa && `Valor da causa: ${a.valorDaCausa}`].filter(Boolean).join(" · ")}</p>
      {a.partes && <p className="text-sm text-gray-400">Autor: {a.partes.autor || "—"} · Réu: {a.partes.reu || "—"}{a.partes.outros?.length ? ` · Outros: ${a.partes.outros.join(", ")}` : ""}</p>}
      {a._meta?.omitted && <p className="text-xs text-amber-200">Autos muito longos: lemos o começo e o fim, sem as {a._meta.omitted}.</p>}
    </div>

    <div className="grid lg:grid-cols-2 gap-4">
      <Block title="Linha do tempo">{(a.linhaDoTempo || []).map((e, i) => <li key={i}><span className="text-gray-400">{e.data || "s/d"}</span> — {e.evento}<span className="text-gray-500">{page(e)}</span></li>)}</Block>
      <Block title="Decisões">{(a.decisoes || []).map((d, i) => <li key={i}><span className="text-gray-400">{d.data || "s/d"}</span> — {d.resumo}<span className="text-gray-500">{page(d)}</span></li>)}</Block>
      <Block title="Pedidos">{(a.pedidos || []).map((p, i) => <li key={i}>{p.pedido}<span className="text-gray-500">{page(p)}</span></li>)}</Block>
      <Block title="Provas">{(a.provas || []).map((p, i) => <li key={i}>{p.prova}{p.favorece && p.favorece !== "neutro" ? <span className="text-gray-400"> · favorece o {p.favorece === "reu" ? "réu" : "autor"}</span> : null}<span className="text-gray-500">{page(p)}</span></li>)}</Block>
      <Block title="Autor: pontos fortes" tone="good">{(a.pontosFortes?.autor || []).map((p, i) => <li key={i}>{p.ponto}<span className="text-gray-500">{page(p)}</span></li>)}</Block>
      <Block title="Autor: pontos fracos" tone="bad">{(a.pontosFracos?.autor || []).map((p, i) => <li key={i}>{p.ponto}<span className="text-gray-500">{page(p)}</span></li>)}</Block>
      <Block title="Réu: pontos fortes" tone="good">{(a.pontosFortes?.reu || []).map((p, i) => <li key={i}>{p.ponto}<span className="text-gray-500">{page(p)}</span></li>)}</Block>
      <Block title="Réu: pontos fracos" tone="bad">{(a.pontosFracos?.reu || []).map((p, i) => <li key={i}>{p.ponto}<span className="text-gray-500">{page(p)}</span></li>)}</Block>
      <Block title="Pendências">{(a.pendencias || []).map((p, i) => <li key={i}>{p}</li>)}</Block>
      <Block title="Próximos passos">{(a.proximosPassos || []).map((p, i) => <li key={i}>{p}</li>)}</Block>
    </div>
    {a.alertas?.length ? <Block title="Alertas" tone="bad">{a.alertas.map((p, i) => <li key={i}>{p}</li>)}</Block> : null}
    <p className="text-xs text-gray-500">Leitura feita por IA a partir do texto dos autos. Confira cada ponto na página indicada antes de usar em peça ou parecer.</p>
  </section>
}

function Block({ title, children, tone }: { title: string; children: React.ReactNode[] | React.ReactNode; tone?: "good" | "bad" }) {
  const list = Array.isArray(children) ? children : [children]
  return <div className={`rounded-2xl border bg-[#111118] p-4 ${tone === "good" ? "border-green-500/30" : tone === "bad" ? "border-amber-500/30" : "border-[#2a2a35]"}`}>
    <h3 className="font-semibold mb-2">{title}</h3>
    {list.length ? <ul className="space-y-1.5 text-sm text-gray-200 list-disc pl-5">{list}</ul> : <p className="text-sm text-gray-500">Nada encontrado nos autos.</p>}
  </div>
}
