// Placar da vara por tese — contagens reais, sem percentuais nem previsão de resultado.
//
// O placar é montado a partir das refs da tese (decisões do mesmo juízo que a
// sustentam, já com link). Conta APENAS decisões com link público: cada número
// exibido abre os julgados por trás dele. Refs sem link não entram na conta
// (vão para `semLink`) e refs sem resultado lido vão para `outros`.
// Puro (sem imports): usado pela edge function decision-intelligence e testado
// pelo vitest a partir de src/intelligence.

export type ThesisOutcomeBucket =
  | "procedente"
  | "parcialmente_procedente"
  | "improcedente"
  | "outros"

export type ThesisScoreboardRef = {
  processNumber?: string | null
  date?: string | null
  kind?: string | null
  outcome?: string | null
  outcomeLabel?: string | null
  link?: string | null
  label?: string | null
}

export type ThesisScoreboardDecision = {
  processNumber: string | null
  date: string | null
  kind: string | null
  outcome: ThesisOutcomeBucket
  outcomeLabel: string | null
  link: string
}

export type ThesisScoreboard = {
  /** Decisões com link contadas no placar. */
  total: number
  procedente: number
  parcialmente_procedente: number
  improcedente: number
  outros: number
  /** Uma entrada por decisão contada, sempre com link. */
  decisions: ThesisScoreboardDecision[]
  /** Refs com resultado lido mas sem link: fora da conta. */
  semLink: number
  hasBase: boolean
  note: string
}

export const THESIS_SCOREBOARD_NOTE =
  "Contagem de decisões publicadas do mesmo juízo que sustentam esta tese. Não é chance de êxito nem previsão de resultado — confira cada decisão."

const OUTCOME_LABELS: Record<ThesisOutcomeBucket, string> = {
  procedente: "Procedente",
  parcialmente_procedente: "Parcialmente procedente",
  improcedente: "Improcedente",
  outros: "Outro resultado",
}

/** Normaliza o resultado lido do texto da decisão (slug do DJEN ou rótulo em PT). */
export function normalizeThesisOutcome(value: string | null | undefined): ThesisOutcomeBucket | null {
  const raw = String(value || "").trim().toLocaleLowerCase("pt-BR")
  if (!raw) return null
  const slug = raw.replace(/[\s-]+/g, "_")
  if (slug === "procedente") return "procedente"
  if (slug === "parcialmente_procedente") return "parcialmente_procedente"
  if (slug === "improcedente") return "improcedente"
  if (slug === "extinto_sem_merito" || slug === "homologacao" || slug === "deferido" || slug === "indeferido") return "outros"
  const text = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  // "improcedente" contém "procedente": testar a negação antes.
  if (/improcedente/.test(text)) return "improcedente"
  if (/parcialmente procedente|procedente em parte/.test(text)) return "parcialmente_procedente"
  if (/procedente/.test(text)) return "procedente"
  if (/extinto sem merito|homolog|deferido|indeferido/.test(text)) return "outros"
  return null
}

export function thesisOutcomeLabel(bucket: ThesisOutcomeBucket): string {
  return OUTCOME_LABELS[bucket]
}

export function buildThesisScoreboard(refs: ThesisScoreboardRef[] | null | undefined): ThesisScoreboard {
  const decisions: ThesisScoreboardDecision[] = []
  let semLink = 0
  for (const ref of Array.isArray(refs) ? refs : []) {
    const bucket = normalizeThesisOutcome(ref?.outcome) ?? normalizeThesisOutcome(ref?.outcomeLabel)
    if (!bucket) continue
    if (!ref?.link) {
      semLink++
      continue
    }
    decisions.push({
      processNumber: ref.processNumber ?? null,
      date: ref.date ?? null,
      kind: ref.kind ?? null,
      outcome: bucket,
      outcomeLabel: ref.outcomeLabel || OUTCOME_LABELS[bucket],
      link: ref.link,
    })
  }
  const count = (bucket: ThesisOutcomeBucket) => decisions.filter((d) => d.outcome === bucket).length
  return {
    total: decisions.length,
    procedente: count("procedente"),
    parcialmente_procedente: count("parcialmente_procedente"),
    improcedente: count("improcedente"),
    outros: count("outros"),
    decisions,
    semLink,
    hasBase: decisions.length > 0,
    note: THESIS_SCOREBOARD_NOTE,
  }
}
