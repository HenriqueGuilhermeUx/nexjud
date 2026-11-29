// Leitura dos autos → contexto para o gerador de peças.

export type PageRef = { pagina?: number | null }
export type CaseFileAnalysis = {
  resumo: string
  partes?: { autor?: string; reu?: string; outros?: string[] }
  objeto?: string
  fase?: string
  valorDaCausa?: string | null
  linhaDoTempo?: ({ data?: string | null; evento: string } & PageRef)[]
  pedidos?: ({ pedido: string } & PageRef)[]
  provas?: ({ prova: string; favorece?: string } & PageRef)[]
  decisoes?: ({ data?: string | null; resumo: string } & PageRef)[]
  pontosFortes?: { autor?: ({ ponto: string } & PageRef)[]; reu?: ({ ponto: string } & PageRef)[] }
  pontosFracos?: { autor?: ({ ponto: string } & PageRef)[]; reu?: ({ ponto: string } & PageRef)[] }
  pendencias?: string[]
  proximosPassos?: string[]
  alertas?: string[]
  _meta?: { omitted?: string | null; pages?: number | null }
}

const page = (r: PageRef) => (r.pagina ? ` (p. ${r.pagina})` : "")

export function analysisToDraftContext(a: CaseFileAnalysis, side: string) {
  const lines = [
    a.resumo,
    a.objeto ? `Objeto: ${a.objeto}` : "",
    a.fase ? `Fase: ${a.fase}` : "",
    a.pedidos?.length ? `Pedidos: ${a.pedidos.map(p => p.pedido).join("; ")}` : "",
    a.decisoes?.length ? `Decisões: ${a.decisoes.map(d => `${d.data || ""} ${d.resumo}`.trim()).join("; ")}` : "",
    a.provas?.length ? `Provas: ${a.provas.map(p => `${p.prova}${p.favorece ? ` (favorece ${p.favorece})` : ""}${page(p)}`).join("; ")}` : "",
  ].filter(Boolean)
  const mine = side === "reu" ? a.pontosFracos?.reu : a.pontosFracos?.autor
  const theirs = side === "reu" ? a.pontosFracos?.autor : a.pontosFracos?.reu
  const focus = [
    theirs?.length ? `Explorar as fragilidades da outra parte: ${theirs.map(p => p.ponto).join("; ")}.` : "",
    mine?.length ? `Defender nossos pontos fracos: ${mine.map(p => p.ponto).join("; ")}.` : "",
  ].filter(Boolean).join(" ")
  return { caseText: lines.join("\n"), focus }
}

