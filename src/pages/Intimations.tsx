import IntimationsPanel from "@/components/IntimationsPanel"

// Página de intimações e prazos (todas as intimações em nome das OABs do escritório).
export default function Intimations() {
  return <div className="max-w-6xl mx-auto px-4 py-8 space-y-6">
    <header className="space-y-2">
      <p className="text-xs uppercase tracking-widest text-primary font-bold">NexJud · Prazos</p>
      <h1 className="text-3xl font-bold">Nunca mais perca um prazo</h1>
      <p className="text-gray-400 max-w-3xl">Lemos o Diário de Justiça Eletrônico Nacional (DJEN/CNJ) todos os dias, encontramos as intimações em nome da sua OAB, contamos o prazo e mandamos para a sua agenda e o seu e-mail.</p>
    </header>
    <IntimationsPanel />
  </div>
}
