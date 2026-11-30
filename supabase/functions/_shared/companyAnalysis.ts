// Análise de processos de uma empresa (sem chamadas de rede nem APIs do Deno: roda também nos testes).
// Usada pelo dossiê de CNPJ e pelo monitoramento de devedores.

import { onlyDigits } from "./cnj.ts"

// deno-lint-ignore no-explicit-any
type Any = any

export type Polo = "passivo" | "ativo" | "outro" | null
export type ProcessKind = "recuperacao_judicial" | "falencia" | "execucao_fiscal" | "cobranca" | "trabalhista" | "outro"

export type CompanyProcess = {
  number: string
  startedAt: string | null
  court: string | null
  className: string | null
  subjects: string[]
  value: number | null
  active: boolean | null
  polo: Polo
  url: string | null
}

export type ProviderFetch = {
  ok: boolean
  error?: string
  status?: number
  company: { name: string | null; total: number } | null
  items: CompanyProcess[]
  truncated: boolean
  credits: number
}

export interface LitigationProvider {
  name: string
  fetchCompanyProcesses(cnpj: string, maxPages: number): Promise<ProviderFetch>
  getProcess(processNumber: string, cnpj: string): Promise<{ process: CompanyProcess | null; credits: number }>
  createNewProcessMonitor(cnpj: string): Promise<{ ok: boolean; externalId?: string; error?: string; credits: number }>
  deleteMonitor(externalId: string): Promise<boolean>
}

// ---------------------------------------------------------------------------- CNPJ

export function normalizeCnpj(value: unknown): string {
  return onlyDigits(String(value || "")).slice(0, 14)
}

export function validCnpj(cnpj: string): boolean {
  if (!/^\d{14}$/.test(cnpj) || /^(\d)\1{13}$/.test(cnpj)) return false
  const calc = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    const sum = weights.reduce((acc, w, i) => acc + Number(cnpj[i]) * w, 0)
    const r = sum % 11
    return r < 2 ? 0 : 11 - r
  }
  return calc(12) === Number(cnpj[12]) && calc(13) === Number(cnpj[13])
}

export function formatCnpj(cnpj: string): string {
  return cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5")
}

// ---------------------------------------------------------------------------- Classificação

const normalize = (v: unknown) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()

export function classifyProcess(p: Pick<CompanyProcess, "number" | "className" | "subjects">): ProcessKind {
  const text = normalize(`${p.className || ""} ${(p.subjects || []).join(" ")}`)
  if (/recuperacao (judicial|extrajudicial)/.test(text)) return "recuperacao_judicial"
  if (/falencia|autofalencia/.test(text)) return "falencia"
  if (/execucao fiscal/.test(text)) return "execucao_fiscal"
  if (/execucao de titulo|cumprimento de sentenca|acao monitoria|monitoria|execucao/.test(text)) return "cobranca"
  // Justiça do Trabalho: segmento J = 5 no número CNJ (NNNNNNN-DD.AAAA.J.TR.OOOO)
  const digits = onlyDigits(p.number)
  if (digits.length === 20 && digits[13] === "5") return "trabalhista"
  if (/reclamacao trabalhista|acao trabalhista/.test(text)) return "trabalhista"
  return "outro"
}

export const KIND_LABEL: Record<ProcessKind, string> = {
  recuperacao_judicial: "Recuperação judicial",
  falencia: "Falência",
  execucao_fiscal: "Execução fiscal",
  cobranca: "Cobrança/execução",
  trabalhista: "Trabalhista",
  outro: "Novo processo",
}

/** Prioridade do alerta de devedor. */
export function kindPriority(kind: ProcessKind, polo: Polo): "critical" | "high" | "normal" {
  if (kind === "recuperacao_judicial" || kind === "falencia") return "critical"
  if ((kind === "execucao_fiscal" || kind === "cobranca") && polo !== "ativo") return "high"
  return "normal"
}

export type CompanyRegistry = {
  name: string | null
  tradeName: string | null
  status: string | null
  openedAt: string | null
  capital: number | null
  size: string | null
  city: string | null
  uf: string | null
  activity: string | null
}

// ---------------------------------------------------------------------------- Dossiê

type Bucket = { count: number; active: number; value: number }
const bucket = (): Bucket => ({ count: 0, active: 0, value: 0 })

export type Dossier = {
  cnpj: string
  provider: string
  generatedAt: string
  registry: CompanyRegistry | null
  company: { name: string | null; totalProcesses: number }
  analyzed: number
  truncated: boolean
  asDefendant: Bucket
  asPlaintiff: { count: number }
  fiscal: Bucket
  collections: Bucket
  labor: Bucket
  insolvency: Array<{ number: string; kind: ProcessKind; startedAt: string | null; court: string | null; active: boolean | null; url: string | null }>
  growth: { byYear: Array<{ year: number; count: number }>; last12: number; previous12: number; changePct: number | null }
  topCourts: Array<{ court: string; count: number }>
  recent: Array<{ number: string; startedAt: string | null; court: string | null; className: string | null; kind: ProcessKind; value: number | null; active: boolean | null; url: string | null }>
  risk: { level: "baixo" | "moderado" | "alto" | "critico"; reasons: string[] }
}

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })

export function buildDossier(cnpj: string, provider: string, fetched: ProviderFetch, registry: CompanyRegistry | null): Dossier {
  const items = fetched.items
  const asDefendant = bucket(), fiscal = bucket(), collections = bucket(), labor = bucket()
  let plaintiff = 0
  const insolvency: Dossier["insolvency"] = []
  const courts = new Map<string, number>()
  const now = Date.now()
  const year = new Date().getFullYear()
  const byYear = new Map<number, number>()
  let last12 = 0, previous12 = 0
  const defendantList: Array<CompanyProcess & { kind: ProcessKind }> = []

  for (const p of items) {
    const kind = classifyProcess(p)
    const add = (b: Bucket) => { b.count++; if (p.active) { b.active++; b.value += p.value || 0 } }
    if (kind === "recuperacao_judicial" || kind === "falencia") {
      if (p.polo === "ativo" || p.polo === "passivo") insolvency.push({ number: p.number, kind, startedAt: p.startedAt, court: p.court, active: p.active, url: p.url })
    }
    if (p.polo === "ativo") { plaintiff++; continue }
    if (p.polo !== "passivo") continue
    add(asDefendant)
    if (kind === "execucao_fiscal") add(fiscal)
    if (kind === "cobranca") add(collections)
    if (kind === "trabalhista") add(labor)
    defendantList.push({ ...p, kind })
    if (p.court) courts.set(p.court, (courts.get(p.court) || 0) + 1)
    const t = p.startedAt ? new Date(p.startedAt).getTime() : NaN
    if (Number.isFinite(t)) {
      const y = new Date(t).getFullYear()
      if (y >= year - 4) byYear.set(y, (byYear.get(y) || 0) + 1)
      const ageDays = (now - t) / 86_400_000
      if (ageDays <= 365) last12++
      else if (ageDays <= 730) previous12++
    }
  }

  const changePct = previous12 > 0 ? Math.round(((last12 - previous12) / previous12) * 100) : null
  const reasons: string[] = []
  let level: Dossier["risk"]["level"] = "baixo"
  const raise = (to: Dossier["risk"]["level"]) => {
    const order = ["baixo", "moderado", "alto", "critico"]
    if (order.indexOf(to) > order.indexOf(level)) level = to
  }
  const activeInsolvency = insolvency.filter((i) => i.active !== false)
  if (activeInsolvency.length) {
    raise("critico")
    reasons.push(`${activeInsolvency.some((i) => i.kind === "falencia") ? "Processo de falência" : "Recuperação judicial"} em andamento: créditos podem entrar na fila do plano ou da massa falida.`)
  }
  const status = normalize(registry?.status)
  if (status && status !== "ativa") {
    raise("alto")
    reasons.push(`Situação cadastral na Receita: ${registry?.status}.`)
  }
  if (fiscal.active >= 3) { raise("alto"); reasons.push(`${fiscal.active} execuções fiscais ativas${fiscal.value ? ` (${brl(fiscal.value)})` : ""}: dívida com o Fisco costuma ter preferência sobre o seu crédito.`) }
  else if (fiscal.active > 0) { raise("moderado"); reasons.push(`${fiscal.active} ${fiscal.active === 1 ? "execução fiscal ativa" : "execuções fiscais ativas"}.`) }
  if (collections.active >= 3) { raise("alto"); reasons.push(`${collections.active} cobranças/execuções de outros credores em andamento${collections.value ? ` (${brl(collections.value)})` : ""}.`) }
  else if (collections.active > 0) { raise("moderado"); reasons.push(`${collections.active} ${collections.active === 1 ? "cobrança de outro credor em andamento" : "cobranças de outros credores em andamento"}.`) }
  if (labor.active >= 5) { raise("moderado"); reasons.push(`${labor.active} ações trabalhistas ativas.`) }
  if (changePct !== null && changePct >= 50 && last12 >= 10) { raise("alto"); reasons.push(`Novos processos contra a empresa subiram ${changePct}% nos últimos 12 meses (${last12} contra ${previous12}).`) }
  if (!reasons.length) reasons.push(asDefendant.count ? "Nenhum sinal forte de inadimplência nos processos encontrados." : "Nenhum processo como ré encontrado na base consultada.")

  defendantList.sort((a, b) => String(b.startedAt || "").localeCompare(String(a.startedAt || "")))
  return {
    cnpj,
    provider,
    generatedAt: new Date().toISOString(),
    registry,
    company: { name: registry?.name || fetched.company?.name || null, totalProcesses: Math.max(fetched.company?.total || 0, items.length) },
    analyzed: items.length,
    truncated: fetched.truncated,
    asDefendant,
    asPlaintiff: { count: plaintiff },
    fiscal,
    collections,
    labor,
    insolvency: insolvency.slice(0, 10),
    growth: { byYear: [...Array(5)].map((_, i) => ({ year: year - 4 + i, count: byYear.get(year - 4 + i) || 0 })), last12, previous12, changePct },
    topCourts: [...courts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([court, count]) => ({ court, count })),
    recent: defendantList.slice(0, 12).map((p) => ({ number: p.number, startedAt: p.startedAt, court: p.court, className: p.className, kind: p.kind, value: p.value, active: p.active, url: p.url })),
    risk: { level, reasons },
  }
}
