import { Link } from "react-router-dom"
import MayaCard from "@/components/MayaCard"
import { MAYA_ENABLED } from "@/lib/maya"

// Página da Maya no NexJud: chat completo com o contexto operacional do advogado
// (prazos, intimações, movimentações e processos acompanhados).
export default function MayaAssistant() {
  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-6">
      <header className="space-y-2">
        <p className="text-xs uppercase tracking-widest text-primary font-bold">NexJud · Maya</p>
        <h1 className="text-3xl font-bold">Maya — sua assistente no NexJud</h1>
        <p className="text-gray-400 max-w-3xl">
          Ela conhece os prazos e as movimentações do seu processo, ensina as ferramentas do NexJud e deixa os
          rascunhos prontos para você aprovar — a mensagem ao cliente, a lista do dia, o resumo da semana.
        </p>
      </header>

      {MAYA_ENABLED ? <MayaCard /> : <p className="rounded-2xl border border-white/10 p-5 text-sm text-gray-400">A Maya ainda não foi ativada neste ambiente.</p>}

      <nav className="flex flex-wrap gap-3 text-sm" aria-label="Atalhos do NexJud">
        <Link className="underline text-primary" to="/dashboard/meus-processos">
          Meus processos
        </Link>
        <Link className="underline text-primary" to="/dashboard/intimacoes">
          Intimações e prazos
        </Link>
        <Link className="underline text-primary" to="/dashboard/decision-intelligence">
          DNA do Juiz — estratégia do caso
        </Link>
        <Link className="underline text-primary" to="/dashboard/draft-generator">
          Escrever peça
        </Link>
      </nav>

      <p className="text-xs text-gray-500">
        A Maya trabalha só dentro do NexJud, com o contexto operacional do seu escritório. Ela não dá parecer
        jurídico, não prevê resultado e nunca protocola, ajuíza ou assina nada sozinha.
      </p>
    </div>
  )
}
