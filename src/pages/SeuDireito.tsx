import { FormEvent, useEffect, useState } from "react"
import { Link } from "react-router-dom"
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle,
  FileSearch,
  Gavel,
  Loader2,
  Scale,
  Send,
  ShieldAlert,
  Sparkles,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import {
  SEU_DIREITO_DISCLAIMER,
  SEU_DIREITO_TOPICS,
  askSeuDireito,
  getSeuDireitoStatus,
  registerSeuDireito,
  submitSeuDireitoLead,
  type SeuDireitoAskResponse,
  type SeuDireitoTopicId,
} from "@/services/seuDireitoService"
import { trackSeuDireitoFunnel } from "@/lib/marketingAttribution"

const UFS = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS",
  "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC",
  "SP", "SE", "TO",
]

// Superfície pública do "Seu Direito by NexJud": 3 perguntas grátis por dia,
// sem cadastro (6/dia para quem se cadastra). A resposta vem em 3 partes,
// com fundamento real ou silêncio. Nada aqui promete resultado, prazo certo
// ou valor de indenização.
// Vive no subdomínio próprio seudireito.nexjudsolucoes.com.br (roteamento
// por host em src/App.tsx): o teste de CNJ e o login ficam no site principal,
// por isso os links abaixo são absolutos para nexjudsolucoes.com.br.
// Regra de linguagem do NexJud: âncora em "seu processo"; a vara entra como
// o lugar onde ele tramita — nunca "sua vara" solta.
const CNJ_TEST_URL = "https://nexjudsolucoes.com.br/#consulta-gratis"
const NEXJUD_LOGIN_URL = "https://nexjudsolucoes.com.br/login"
export default function SeuDireito() {
  const [topic, setTopic] = useState<SeuDireitoTopicId | "">("")
  const [question, setQuestion] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [limitReached, setLimitReached] = useState(false)
  const [remaining, setRemaining] = useState<number | null>(null)
  const [limit, setLimit] = useState(3)
  const [result, setResult] = useState<SeuDireitoAskResponse | null>(null)
  const [showLeadForm, setShowLeadForm] = useState(false)
  const [leadName, setLeadName] = useState("")
  const [leadContact, setLeadContact] = useState("")
  const [leadRegion, setLeadRegion] = useState("")
  const [leadConsent, setLeadConsent] = useState(false)
  const [leadLoading, setLeadLoading] = useState(false)
  const [leadError, setLeadError] = useState("")
  const [leadSent, setLeadSent] = useState(false)

  useEffect(() => {
    document.title = "Seu Direito by NexJud — Tire sua dúvida grátis"
    getSeuDireitoStatus().then((status) => {
      if (status) {
        setRemaining(status.remaining_today)
        if (typeof status.limit === "number" && status.limit > 0) setLimit(status.limit)
        if (status.remaining_today <= 0) setLimitReached(true)
      }
    }).catch(() => { /* a página funciona sem o contador */ })
  }, [])

  async function submitQuestion(event: FormEvent) {
    event.preventDefault()
    setError("")
    setResult(null)
    if (question.trim().length < 10) {
      setError("Escreva sua dúvida com um pouco mais de detalhe (pelo menos 10 caracteres).")
      return
    }
    setLoading(true)
    trackSeuDireitoFunnel("question_asked", topic || undefined)
    try {
      const response = await askSeuDireito(question.trim(), topic || undefined)
      if (response.error || !response.data) {
        setError(response.error || "Não foi possível responder agora.")
        if (response.limitReached) {
          setLimitReached(true)
          setRemaining(0)
          setShowLeadForm(true)
        }
        return
      }
      setResult(response.data)
      trackSeuDireitoFunnel("answer_received", response.data.topic || topic || undefined)
      if (typeof response.data.remaining_today === "number") {
        setRemaining(response.data.remaining_today)
        if (response.data.remaining_today <= 0) setLimitReached(true)
      }
      if (typeof response.data.limit === "number" && response.data.limit > 0) {
        setLimit(response.data.limit)
      }
      if (response.data.sensitive || response.data.needs_cnj) setShowLeadForm(false)
    } finally {
      setLoading(false)
    }
  }

  async function submitRegister() {
    setLeadError("")
    setLeadLoading(true)
    try {
      const response = await registerSeuDireito({ name: leadName, email: leadContact, consent: leadConsent })
      if (response.error || !response.data) {
        setLeadError(response.error || "Não foi possível cadastrar agora.")
        return
      }
      trackSeuDireitoFunnel("registered")
      setLimit(response.data.limit)
      setRemaining(response.data.remaining_today)
      if (response.data.remaining_today > 0) setLimitReached(false)
    } finally {
      setLeadLoading(false)
    }
  }

  async function submitLead(event: FormEvent) {
    event.preventDefault()
    setLeadError("")
    setLeadLoading(true)
    try {
      const response = await submitSeuDireitoLead({
        name: leadName,
        contact: leadContact,
        topic: topic || result?.topic || undefined,
        region: leadRegion || undefined,
        question_id: result?.question_id || undefined,
        consent: leadConsent,
      })
      if (response.error) {
        setLeadError(response.error)
        return
      }
      trackSeuDireitoFunnel("lead_submitted", topic || result?.topic || undefined)
      setLeadSent(true)
    } finally {
      setLeadLoading(false)
    }
  }

  const answer = result?.answer

  return (
    <div className="min-h-screen bg-[#0a0a0f] text-white">
      <nav className="border-b border-[#1e293b] bg-[#0a0a0f]/80">
        <div className="max-w-7xl mx-auto px-4 py-4 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center">
            <span className="inline-flex items-center gap-2 text-2xl font-extrabold tracking-tight" aria-label="NexJud">
              <Gavel aria-hidden="true" className="h-7 w-7 text-[#818cf8]" />
              <span>Nex<span className="text-[#818cf8]">Jud</span></span>
            </span>
          </Link>
          <a href={NEXJUD_LOGIN_URL}>
            <Button variant="outline" className="border-[#334155] text-white hover:bg-[#111827]">Entrar</Button>
          </a>
        </div>
      </nav>

      <main className="max-w-3xl mx-auto px-4 py-12">
        <div className="text-center">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#6366f1]/10 border border-[#6366f1]/20 mb-6">
            <Scale className="w-4 h-4 text-[#22d3ee]" />
            <span className="text-sm text-gray-300">Seu Direito by NexJud · grátis</span>
          </div>
          <h1 className="text-4xl md:text-5xl font-bold mb-4 leading-tight">Tire sua dúvida</h1>
          <p className="text-lg text-gray-300 max-w-2xl mx-auto">
            Pergunte em linguagem comum — demissão, compra com defeito, pensão, INSS, nome sujo, multa — e receba
            uma resposta simples, com os próximos passos — e, quando houver fundamento confiável, a fonte oficial para você conferir. 3 perguntas grátis por dia, sem cadastro; cadastrando nome e e-mail, são 6 por dia.
          </p>
          {remaining !== null && (
            <p className="mt-4 text-sm text-gray-400">
              Você ainda tem <span className="font-semibold text-white">{remaining} de {limit} perguntas grátis</span> hoje.
            </p>
          )}
        </div>

        <div className="mt-8 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-amber-100/90 flex gap-3">
          <ShieldAlert className="w-5 h-5 shrink-0 text-amber-300" />
          <p>{SEU_DIREITO_DISCLAIMER}</p>
        </div>

        <form onSubmit={submitQuestion} className="mt-8">
          <p className="text-sm font-semibold text-gray-300 mb-3">Sobre o que é a sua dúvida?</p>
          <div className="flex flex-wrap gap-2">
            {SEU_DIREITO_TOPICS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTopic(topic === t.id ? "" : t.id)}
                aria-pressed={topic === t.id}
                title={t.hint}
                className={`rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
                  topic === t.id
                    ? "border-[#6366f1] bg-[#6366f1]/20 text-white"
                    : "border-[#334155] bg-[#121218] text-gray-300 hover:border-[#6366f1]/60"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <label htmlFor="seu-direito-pergunta" className="sr-only">Sua dúvida</label>
          <textarea
            id="seu-direito-pergunta"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            maxLength={1000}
            rows={4}
            placeholder="Ex.: fui demitido sem justa causa, o que recebo?"
            className="mt-4 w-full rounded-xl border border-[#334155] bg-[#0b1020] px-4 py-3 text-white placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-[#6366f1]"
          />
          <p className="mt-1 text-right text-xs text-gray-500">{question.length}/1000</p>

          <Button
            type="submit"
            size="lg"
            disabled={loading || limitReached}
            className="mt-2 w-full gap-2 bg-[#6366f1] hover:bg-[#5558e3] text-white"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {loading ? "Pensando..." : "Perguntar grátis"}
          </Button>
        </form>

        {error && (
          <p role="alert" className="mt-6 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
            {error}
          </p>
        )}

        {result?.needs_cnj && (
          <Card className="mt-6 p-6 border-[#6366f1]/40 bg-[#6366f1]/10">
            <h2 className="text-lg font-bold flex items-center gap-2"><FileSearch className="w-5 h-5 text-[#a5b4fc]" />Análise de processo específico</h2>
            <p className="mt-2 text-gray-200">{result.message}</p>
            <a href={CNJ_TEST_URL}>
              <Button className="mt-4 gap-2 bg-[#6366f1] hover:bg-[#5558e3] text-white">
                Testar meu processo grátis <ArrowRight className="w-4 h-4" />
              </Button>
            </a>
          </Card>
        )}

        {result?.sensitive && (
          <Card className="mt-6 p-6 border-amber-500/40 bg-amber-500/5">
            <h2 className="text-lg font-bold flex items-center gap-2 text-amber-300">
              <AlertTriangle className="w-5 h-5" />Esse assunto precisa de uma pessoa, não de uma resposta automática
            </h2>
            <p className="mt-2 text-gray-200 leading-relaxed">{result.message}</p>
            <p className="mt-3 text-sm text-gray-300">
              Se quiser, deixe seus dados abaixo — nossa triagem entra em contato. Não usamos suas perguntas sensíveis para nenhum outro fim.
            </p>
            <Button variant="outline" className="mt-4 border-[#334155] text-white hover:bg-[#111827]" onClick={() => setShowLeadForm(true)}>
              Deixar meus dados para contato
            </Button>
          </Card>
        )}

        {answer && (
          <div className="mt-6 space-y-4">
            <Card className="p-6">
              <p className="text-xs uppercase tracking-widest text-[#22d3ee]">O que a lei diz</p>
              <p className="mt-2 text-gray-100 leading-relaxed">{answer.o_que_a_lei_diz}</p>
            </Card>
            <Card className="p-6">
              <p className="text-xs uppercase tracking-widest text-[#22d3ee]">O que isso significa no seu caso</p>
              <p className="mt-2 text-gray-100 leading-relaxed">{answer.o_que_significa}</p>
            </Card>
            <Card className="p-6">
              <p className="text-xs uppercase tracking-widest text-[#22d3ee]">Próximos passos</p>
              <p className="mt-2 text-gray-100 leading-relaxed">{answer.proximos_passos}</p>
            </Card>

            <Card className="p-6">
              <p className="text-xs uppercase tracking-widest text-[#22d3ee]">Fundamento</p>
              {result?.has_foundation && result?.sources && result.sources.length > 0 ? (
                <ul className="mt-2 space-y-2 text-sm text-gray-200">
                  {result.sources.map((source, index) => (
                    <li key={`${source.ref}-${index}`}>
                      {source.type === "lei" ? "Lei: " : "Decisão: "}{source.ref}
                      {source.url ? (
                        <> · <a href={source.url} target="_blank" rel="noreferrer" className="text-[#a5b4fc] hover:underline">conferir fonte</a></>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-gray-300">
                  Não encontramos um fundamento confiável para citar nesta resposta — por isso não listamos lei ou decisão aqui.
                  {result?.fallback ? " A resposta foi gerada com cautela por instabilidade no serviço." : ""}
                </p>
              )}
              <p className="mt-3 text-xs text-gray-500">{SEU_DIREITO_DISCLAIMER}</p>
            </Card>

            <Card className="p-6 border-[#6366f1]/40 bg-gradient-to-r from-[#6366f1]/20 to-[#22d3ee]/10">
              <h2 className="text-xl font-bold flex items-center gap-2"><Sparkles className="w-5 h-5 text-[#22d3ee]" />Quer a análise do seu caso?</h2>
              <p className="mt-2 text-gray-200">
                Se você já tem um processo, faça o teste gratuito pelo número CNJ e veja como a vara judicial onde
                seu processo tramita tem decidido — sem cadastro.
              </p>
              <div className="mt-4 flex flex-col sm:flex-row gap-3">
                <a href={CNJ_TEST_URL}>
                  <Button className="gap-2 bg-[#6366f1] hover:bg-[#5558e3] text-white">
                    Testar meu processo grátis <ArrowRight className="w-4 h-4" />
                  </Button>
                </a>
                <Button variant="outline" className="border-[#334155] text-white hover:bg-[#111827]" onClick={() => setShowLeadForm(true)}>
                  Quero falar com a triagem
                </Button>
              </div>
            </Card>
          </div>
        )}

        {(showLeadForm || limitReached) && (
          <Card className="mt-6 p-6">
            {leadSent ? (
              <div className="flex gap-3">
                <CheckCircle className="w-6 h-6 text-green-400 shrink-0" />
                <div>
                  <h2 className="font-bold text-lg">Dados recebidos</h2>
                  <p className="text-gray-300 mt-1">
                    Obrigado! Nossa triagem entra em contato. E você pode perguntar novamente amanhã — são 3 perguntas grátis por dia.
                  </p>
                </div>
              </div>
            ) : (
              <form onSubmit={submitLead}>
                <h2 className="font-bold text-lg">Deixe seus dados para a análise do seu caso</h2>
                <p className="text-sm text-gray-400 mt-1">
                  Nome e e-mail ou WhatsApp. Usamos só para entrar em contato sobre o seu caso — sem repasse para terceiros.
                </p>
                <div className="mt-4 space-y-3">
                  <div>
                    <label htmlFor="lead-nome" className="text-sm text-gray-300">Nome</label>
                    <Input id="lead-nome" value={leadName} onChange={(event) => setLeadName(event.target.value)} placeholder="Seu nome" autoComplete="name" />
                  </div>
                  <div>
                    <label htmlFor="lead-contato" className="text-sm text-gray-300">E-mail ou WhatsApp</label>
                    <Input id="lead-contato" value={leadContact} onChange={(event) => setLeadContact(event.target.value)} placeholder="voce@email.com ou (11) 99999-9999" autoComplete="email" />
                  </div>
                  <div>
                    <label htmlFor="lead-uf" className="text-sm text-gray-300">Estado (opcional)</label>
                    <select
                      id="lead-uf"
                      value={leadRegion}
                      onChange={(event) => setLeadRegion(event.target.value)}
                      className="mt-1 flex h-10 w-full rounded-md border border-[#334155] bg-[#0b1020] px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#6366f1]"
                    >
                      <option value="">Selecione</option>
                      {UFS.map((uf) => <option key={uf} value={uf}>{uf}</option>)}
                    </select>
                  </div>
                  <label className="flex items-start gap-2 text-sm text-gray-300">
                    <input
                      type="checkbox"
                      checked={leadConsent}
                      onChange={(event) => setLeadConsent(event.target.checked)}
                      className="mt-1 h-4 w-4 accent-[#6366f1]"
                    />
                    <span>Autorizo o NexJud a usar meus dados para entrar em contato sobre o meu caso.</span>
                  </label>
                </div>
                {leadError && <p role="alert" className="mt-3 text-sm text-red-300">{leadError}</p>}
                {limitReached && limit < 6 && (
                  <Button type="button" onClick={submitRegister} disabled={leadLoading} className="mt-4 mr-3 gap-2 bg-[#0ea5e9] hover:bg-[#0284c7] text-white">
                    Cadastrar e ganhar +3 perguntas hoje
                  </Button>
                )}
                <Button type="submit" disabled={leadLoading} className="mt-4 gap-2 bg-[#6366f1] hover:bg-[#5558e3] text-white">
                  {leadLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  Enviar meus dados
                </Button>
              </form>
            )}
          </Card>
        )}

        <p className="mt-10 text-center text-xs text-gray-500">
          O NexJud não prevê nem garante resultados. Fontes citadas nas respostas podem ser conferidas nos links indicados.
        </p>
      </main>
    </div>
  )
}
