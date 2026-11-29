// Perfil de estilo do escritório (office_style_profiles) convertido em instruções para a IA.

/** Bloco de instruções de estilo para o gerador de peças (exportado para teste). */
export function styleInstructions(profile: Record<string, unknown>): string {
  const lines: string[] = []
  const add = (label: string, value: unknown) => {
    if (!value) return
    const text = Array.isArray(value) ? value.filter(Boolean).join("; ") : String(value)
    if (text.trim()) lines.push(`- ${label}: ${text.slice(0, 600)}`)
  }
  add("Tom", profile.tom)
  add("Pessoa verbal", profile.pessoa)
  add("Endereçamento", profile.enderecamento)
  add("Qualificação", profile.qualificacao)
  add("Estrutura habitual", profile.estrutura)
  add("Títulos", profile.titulos)
  add("Aberturas", profile.aberturas)
  add("Conectivos", profile.conectivos)
  add("Citações", profile.citacoes)
  add("Pedidos", profile.pedidos)
  add("Fechamento", profile.fechamento)
  add("Expressões características", profile.expressoes)
  add("Evitar", profile.evitar)
  add("Extensão", profile.extensao)
  add("Exemplo de parágrafo", profile.exemploParagrafo)
  return lines.join("\n")
}
