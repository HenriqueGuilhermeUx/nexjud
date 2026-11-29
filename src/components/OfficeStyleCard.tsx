import { useEffect, useState } from "react"
import { FileUp, Loader2, PenLine, Trash2 } from "lucide-react"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/context/AuthContext"
import { extractFileText } from "@/lib/fileText"
import { invokeFunction } from "@/lib/invokeFunction"

// Peças no estilo do escritório: o advogado sobe de 2 a 6 peças suas e o gerador passa a
// escrever com a mesma estrutura, tom e fórmulas. As peças não são guardadas.

type Profile = { resumo?: string; tom?: string; estrutura?: string[]; fechamento?: string }
type StyleRow = { profile: Profile; sample_names: string[]; samples_count: number; enabled: boolean; updated_at: string }

export default function OfficeStyleCard({ enabled, onEnabledChange }: { enabled: boolean; onEnabledChange: (v: boolean) => void }) {
  const { user } = useAuth()
  const [style, setStyle] = useState<StyleRow | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState("")
  const [error, setError] = useState("")
  const [open, setOpen] = useState(false)

  async function load() {
    if (!user?.id) return
    const { data } = await supabase.from("office_style_profiles").select("profile,sample_names,samples_count,enabled,updated_at").eq("user_id", user.id).maybeSingle()
    setStyle((data as StyleRow) || null)
    if (data) onEnabledChange(Boolean((data as StyleRow).enabled))
  }
  useEffect(() => { void load() }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  async function learn(files: FileList | null) {
    const list = Array.from(files || []).slice(0, 6)
    if (list.length < 2) { setError("Escolha de 2 a 6 peças suas (PDF com texto, DOCX ou TXT)."); return }
    setBusy(true); setError("")
    try {
      const samples = []
      for (const [i, file] of list.entries()) {
        setProgress(`Lendo ${file.name} (${i + 1} de ${list.length})…`)
        const { text } = await extractFileText(file)
        samples.push({ name: file.name, text: text.replace(/--- Página \d+ ---/g, "") })
      }
      setProgress("Aprendendo o estilo do escritório…")
      const { error } = await invokeFunction("office-style", { action: "learn", samples })
      if (error) { setError(error); return }
      await load()
      onEnabledChange(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível ler as peças.")
    } finally {
      setBusy(false); setProgress("")
    }
  }

  async function toggle(v: boolean) {
    onEnabledChange(v)
    if (style && user?.id) await supabase.from("office_style_profiles").update({ enabled: v }).eq("user_id", user.id)
  }

  async function remove() {
    await invokeFunction("office-style", { action: "delete" })
    setStyle(null)
    onEnabledChange(false)
  }

  return <section className="rounded-2xl border border-[#2a2a35] bg-[#111118] p-5 space-y-3" aria-label="Estilo do escritório">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="font-bold text-lg flex items-center gap-2"><PenLine size={18} className="text-primary" /> Peças no estilo do seu escritório</h2>
        <p className="text-sm text-gray-400">{style ? `Aprendido com ${style.samples_count} peças em ${new Date(style.updated_at).toLocaleDateString("pt-BR")}.` : "Suba de 2 a 6 peças suas e a IA passa a escrever como você: estrutura, tom, fórmulas e pedidos."}</p>
      </div>
      {style && <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
        <input type="checkbox" checked={enabled} onChange={e => { void toggle(e.target.checked) }} className="h-4 w-4 accent-[#6366f1]" /> Usar meu estilo
      </label>}
    </div>

    {style?.profile?.resumo && <p className="text-sm text-gray-200">{style.profile.resumo}</p>}
    {style && <button type="button" className="text-xs underline text-gray-400" onClick={() => setOpen(v => !v)}>{open ? "Esconder detalhes" : "Ver o que aprendemos"}</button>}
    {open && style && <div className="text-xs text-gray-300 space-y-1">
      {style.profile.tom && <p>Tom: {style.profile.tom}</p>}
      {style.profile.estrutura?.length ? <p>Estrutura: {style.profile.estrutura.join(" → ")}</p> : null}
      {style.profile.fechamento && <p>Fechamento: {style.profile.fechamento}</p>}
      <p className="text-gray-500">Peças usadas: {style.sample_names.join(", ")}</p>
    </div>}

    <div className="flex flex-wrap gap-2">
      <label className={`rounded-xl border border-primary/60 px-4 py-2 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer ${busy ? "opacity-50 pointer-events-none" : ""}`}>
        {busy ? <Loader2 className="animate-spin" size={16} /> : <FileUp size={16} />} {style ? "Reaprender com outras peças" : "Enviar minhas peças"}
        <input type="file" multiple accept=".pdf,.docx,.txt" className="hidden" onChange={e => { void learn(e.target.files); e.target.value = "" }} />
      </label>
      {style && <button type="button" onClick={() => { void remove() }} className="rounded-xl border border-[#2a2a35] px-3 py-2 text-sm text-gray-400 inline-flex items-center gap-2"><Trash2 size={14} /> Apagar estilo</button>}
    </div>
    {progress && <p className="text-sm text-gray-300">{progress}</p>}
    {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
    <p className="text-[11px] text-gray-500">As peças são lidas no seu navegador e não ficam guardadas. Guardamos só a descrição do estilo, sem nomes nem dados de clientes.</p>
  </section>
}
