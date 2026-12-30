import { useEffect, useRef, useState } from "react"
import { Loader2, Send, Sparkles } from "lucide-react"
import { askMaya, MAYA_ENABLED, MAYA_SUGGESTIONS, type MayaMessage } from "@/lib/maya"

const GREETING =
  "Oi, sou a Maya. Pergunte sobre os prazos e as movimentações do seu processo, ou peça ajuda para usar o NexJud — teste por CNJ, DNA do Juiz, teses, alertas e peças. Eu preparo os rascunhos; você aprova."

export default function MayaCard({ compact = false }: { compact?: boolean }) {
  const [messages, setMessages] = useState<MayaMessage[]>([{ role: "assistant", content: GREETING }])
  const [input, setInput] = useState("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
  }, [messages.length])

  async function send(text: string) {
    const message = text.trim()
    if (!message || sending) return
    setError("")
    setInput("")
    const history = [...messages, { role: "user" as const, content: message }]
    setMessages(history)
    setSending(true)
    const { response, error: failure } = await askMaya(message, history)
    setSending(false)
    if (failure) {
      setError(failure)
      return
    }
    setMessages([...history, { role: "assistant", content: response || "" }])
  }

  const asked = messages.some((m) => m.role === "user")

  if (!MAYA_ENABLED) return null

  return (
    <section
      className="rounded-2xl border border-primary/40 bg-[#111118] p-5 space-y-4"
      aria-label="Maya — sua assistente no NexJud"
    >
      <div className="flex items-start gap-3">
        <span className="rounded-xl bg-primary/20 p-2 text-primary">
          <Sparkles size={20} />
        </span>
        <div>
          <h2 className="font-semibold text-lg">Maya — sua assistente no NexJud</h2>
          <p className="text-sm text-gray-400">
            Prazos, movimentações e próximos passos do seu processo, com rascunhos prontos para você aprovar.
          </p>
        </div>
      </div>

      <div className={`${compact ? "max-h-72" : "max-h-[480px]"} overflow-y-auto space-y-3 pr-1`}>
        {messages.map((m, i) => (
          <div
            key={i}
            className={`rounded-xl px-4 py-3 text-sm whitespace-pre-line leading-relaxed ${
              m.role === "user" ? "bg-primary/15 border border-primary/30 ml-8" : "bg-[#0f0f15] border border-[#2a2a35]"
            }`}
          >
            {m.content}
          </div>
        ))}
        {sending && (
          <p className="text-sm text-gray-400 inline-flex items-center gap-2">
            <Loader2 className="animate-spin" size={14} /> A Maya está escrevendo…
          </p>
        )}
        <div ref={endRef} />
      </div>

      {!asked && (
        <div className="flex flex-wrap gap-2">
          {MAYA_SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              disabled={sending}
              onClick={() => void send(suggestion)}
              className="rounded-full border border-[#2a2a35] px-3 py-1.5 text-xs font-semibold hover:border-primary/60 disabled:opacity-50"
            >
              {suggestion}
            </button>
          ))}
        </div>
      )}

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void send(input)
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Pergunte à Maya…"
          aria-label="Pergunte à Maya"
          className="flex-1 rounded-xl bg-[#0f0f15] border border-[#2a2a35] px-4 py-3 text-sm"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="rounded-xl bg-primary px-4 py-3 font-bold text-white disabled:opacity-50 inline-flex items-center gap-2"
        >
          <Send size={16} /> Enviar
        </button>
      </form>

      {error && (
        <p role="alert" className="text-sm text-amber-200">
          {error}
        </p>
      )}

      <p className="text-xs text-gray-500">
        A Maya ajuda com o operacional do NexJud. Não dá parecer jurídico, não garante resultado e nunca protocola
        nada sozinha. Confirme os prazos no sistema do tribunal.
      </p>
    </section>
  )
}
