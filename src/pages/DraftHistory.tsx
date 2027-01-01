import { useEffect, useState } from "react"
import { FileText, Trash2, Copy } from "lucide-react"
import { useAuth } from "@/context/AuthContext"
import { getUserDrafts, deleteDraft, registerLawyerReview } from "@/services/draftService"
import { formatLawyerReview, isLawyerReviewLogEnabled } from "@/lib/lawyerReview"
import { generateDraftPdf } from "@/services/draftPdf"

export default function DraftHistory() {
  const { user } = useAuth()
  const [drafts, setDrafts] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [busyId, setBusyId] = useState<string | null>(null)
  // N3 gated: sem VITE_LAWYER_REVIEW_LOG_ENABLED=true nada disto aparece.
  const reviewLogEnabled = isLawyerReviewLogEnabled()
  const [reviewForms, setReviewForms] = useState<Record<string, { name: string; oab: string; note: string }>>({})

  useEffect(() => {
    load()
  }, [user])

  async function load() {
    if (!user?.id) return

    setLoading(true)
    setError("")
    try {
      const data = await getUserDrafts(user.id)
      setDrafts(data || [])
    } catch (cause) {
      console.error(cause)
      setError("Não foi possível carregar suas minutas. Tente novamente.")
    } finally {
      setLoading(false)
    }
  }

  async function remove(id: string) {
    if (!confirm("Excluir esta minuta?")) return
    setBusyId(id)
    setError("")
    try {
      await deleteDraft(id)
      setDrafts((prev) => prev.filter((x) => x.id !== id))
      setNotice("Minuta excluída.")
    } catch (cause) {
      console.error(cause)
      setError("Não foi possível excluir a minuta. Ela continua na sua lista.")
    } finally {
      setBusyId(null)
    }
  }

  async function submitReview(item: any) {
    if (!user?.id) return
    const form = reviewForms[item.id] || { name: "", oab: "", note: "" }
    setBusyId(item.id)
    setError("")
    try {
      const updated = await registerLawyerReview({
        draftId: item.id,
        userId: user.id,
        name: form.name,
        oab: form.oab,
        note: form.note,
      })
      setDrafts((prev) => prev.map((x) => (x.id === item.id ? { ...x, ...updated } : x)))
      setNotice("Revisão registrada nesta peça.")
    } catch (cause: any) {
      console.error(cause)
      setError(cause?.message || "Não foi possível registrar a revisão. Tente novamente.")
    } finally {
      setBusyId(null)
    }
  }

  async function copyDraft(item: any) {
    const r = item.result || {}

    const text = `
${r.title || item.title}

Objetivo:
${r.strategicObjective || "-"}

Tese Central:
${r.mainThesis || "-"}

Estrutura:
${(r.structure || [])
  .map(
    (s: any, i: number) => `
${i + 1}. ${s.section}
${s.content}
`
  )
  .join("\n")}
`

    try {
      await navigator.clipboard.writeText(text)
      setNotice("Minuta copiada.")
    } catch (cause) {
      console.error(cause)
      setError("Não foi possível copiar automaticamente. Verifique as permissões do navegador.")
    }
  }

  if (loading) return <div className="p-6">Carregando minutas...</div>

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-7xl mx-auto p-6 lg:p-10 space-y-6">
        <div>
          <h1 className="text-4xl font-bold">Minutas Salvas</h1>
          <p className="text-muted-foreground mt-2">
            Reabra, copie ou exclua minutas geradas pelo NexJud.
          </p>
        </div>

        {error && <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm">{error} <button type="button" onClick={load} className="ml-2 underline font-semibold">Tentar novamente</button></div>}
        {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
        {drafts.length === 0 && !error ? (
          <div className="rounded-2xl border border-border bg-card p-8 text-center text-muted-foreground">
            Nenhuma minuta salva ainda.
          </div>
        ) : (
          <div className="space-y-4">
            {drafts.map((item) => (
              <div key={item.id} className="rounded-2xl border border-border bg-card p-5">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <FileText className="text-primary" />
                      <h2 className="font-bold text-lg">
                        {item.title || "Minuta NexJud"}
                      </h2>
                    </div>

                    <p className="text-xs text-muted-foreground mt-2">
                      {item.draft_type || "-"} •{" "}
                      {item.created_at
                        ? new Date(item.created_at).toLocaleString("pt-BR")
                        : "-"}
                    </p>
                  </div>

                  <div className="flex gap-3">
                    <button
                      onClick={() => copyDraft(item)}
                      className="px-4 py-2 rounded-xl bg-primary text-white font-semibold flex items-center gap-2"
                    >
                      <Copy size={16} />
                      Copiar
                    </button>

                    <button
  onClick={() => generateDraftPdf(item)}
  className="px-4 py-2 rounded-xl bg-[#171721] border border-border font-semibold flex items-center gap-2"
>
  <FileText size={16} />
  Exportar PDF
</button>

                    <button
                      disabled={busyId === item.id}
                      onClick={() => remove(item.id)}
                      className="px-4 py-2 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 font-semibold flex items-center gap-2"
                    >
                      <Trash2 size={16} />
                      {busyId === item.id ? "Excluindo..." : "Excluir"}
                    </button>
                  </div>
                </div>


                {reviewLogEnabled && (
                  <div className="mt-5 rounded-xl bg-background/50 border border-border p-4 space-y-3">
                    <p className="text-sm font-semibold">Registro de revisão do advogado</p>
                    {formatLawyerReview(item) ? (
                      <p className="text-sm text-primary">{formatLawyerReview(item)}{item.review_note ? ` — ${item.review_note}` : ""}</p>
                    ) : (
                      <p className="text-sm text-muted-foreground">Ainda sem revisão registrada nesta peça.</p>
                    )}
                    <div className="flex flex-col md:flex-row gap-3">
                      <input
                        aria-label="Nome de quem revisou"
                        placeholder="Nome de quem revisou *"
                        className="flex-1 rounded-xl bg-background border border-border px-3 py-2 text-sm"
                        value={reviewForms[item.id]?.name || ""}
                        onChange={(e) => setReviewForms((prev) => ({ ...prev, [item.id]: { name: e.target.value, oab: prev[item.id]?.oab || "", note: prev[item.id]?.note || "" } }))}
                      />
                      <input
                        aria-label="OAB de quem revisou (opcional)"
                        placeholder="OAB (opcional)"
                        className="rounded-xl bg-background border border-border px-3 py-2 text-sm"
                        value={reviewForms[item.id]?.oab || ""}
                        onChange={(e) => setReviewForms((prev) => ({ ...prev, [item.id]: { name: prev[item.id]?.name || "", oab: e.target.value, note: prev[item.id]?.note || "" } }))}
                      />
                      <input
                        aria-label="Nota da revisão (opcional)"
                        placeholder="Nota (opcional)"
                        className="flex-1 rounded-xl bg-background border border-border px-3 py-2 text-sm"
                        value={reviewForms[item.id]?.note || ""}
                        onChange={(e) => setReviewForms((prev) => ({ ...prev, [item.id]: { name: prev[item.id]?.name || "", oab: prev[item.id]?.oab || "", note: e.target.value } }))}
                      />
                      <button
                        disabled={busyId === item.id}
                        onClick={() => submitReview(item)}
                        className="px-4 py-2 rounded-xl bg-primary text-white font-semibold disabled:opacity-60"
                      >
                        {busyId === item.id ? "Registrando..." : "Registrar revisão"}
                      </button>
                    </div>
                  </div>
                )}

                <div className="mt-5 rounded-xl bg-background/50 border border-border p-4">
                  <p className="text-sm text-muted-foreground mb-2">
                    Tese central
                  </p>
                  <p className="text-gray-300">
                    {item.result?.mainThesis || "-"}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
