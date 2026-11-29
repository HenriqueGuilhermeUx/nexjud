// Contagem de prazos a partir de publicações do DJEN.
//
// Regra de ouro: a data calculada nunca deve ficar DEPOIS do prazo real. Por isso:
// - só pulamos feriados nacionais fixados em lei federal e o recesso de 20/12 a 20/1
//   (art. 220 do CPC e art. 775-A da CLT);
// - Carnaval, Sexta-feira Santa e feriados locais NÃO são pulados: se o tribunal fechar,
//   o prazo real termina depois da data mostrada, nunca antes;
// - em processo penal contamos em dias corridos, sem a suspensão de fim de ano
//   (art. 798-A do CPP tem exceções, como réu preso), e só empurramos o vencimento
//   para o próximo dia útil (art. 798, § 3º).
// A data é sempre uma estimativa para conferência no sistema do tribunal.
//
// Contagem (Lei 11.419/2006, art. 4º, §§ 3º e 4º; CPC arts. 219 e 224):
//   disponibilização no DJEN → publicação = 1º dia útil seguinte →
//   início = 1º dia útil seguinte à publicação → vencimento = N-ésimo dia útil contado.

export type DeadlineArea = "civel" | "juizado" | "trabalho" | "penal"
export type DeadlineUnit = "uteis" | "corridos"

export type DeadlineOption = { label: string; days: number; unit: DeadlineUnit; dueDate: string }

export type DeadlineInfo = {
  area: DeadlineArea
  basis: "texto" | "provavel"
  label: string
  days: number
  unit: DeadlineUnit
  availableDate: string
  publicationDate: string
  startDate: string
  dueDate: string
  alternatives: DeadlineOption[]
  caveats: string[]
}

export type DeadlineInput = {
  availableDate: string | null | undefined
  text: string
  kind?: string | null
  court?: string | null
  judgingBody?: string | null
  className?: string | null
  documentType?: string | null
}

const pad = (n: number) => String(n).padStart(2, "0")

export function toIsoDate(value: string | null | undefined): string | null {
  const m = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  const br = String(value || "").match(/^(\d{2})\/(\d{2})\/(\d{4})/)
  return br ? `${br[3]}-${br[2]}-${br[1]}` : null
}

function parse(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

function fmt(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

function addDays(date: Date, n: number): Date {
  return new Date(date.getTime() + n * 86_400_000)
}

/** Feriados nacionais por lei federal (Leis 662/1949, 6.802/1980, 10.607/2002 e 14.759/2023). */
const NATIONAL_FIXED = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"]

export function isNationalHoliday(date: Date): boolean {
  return NATIONAL_FIXED.includes(`${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`)
}

/** 20/12 a 20/01, inclusive: suspensão dos prazos (CPC art. 220; CLT art. 775-A). */
export function inYearEndSuspension(date: Date): boolean {
  const m = date.getUTCMonth() + 1
  const d = date.getUTCDate()
  return (m === 12 && d >= 20) || (m === 1 && d <= 20)
}

export function isBusinessDay(date: Date): boolean {
  const wd = date.getUTCDay()
  return wd !== 0 && wd !== 6 && !isNationalHoliday(date)
}

/** Dia que conta no prazo em dias úteis: dia útil fora do recesso de fim de ano. */
export function isCountingDay(date: Date): boolean {
  return isBusinessDay(date) && !inYearEndSuspension(date)
}

function nextWhere(date: Date, test: (d: Date) => boolean): Date {
  let d = addDays(date, 1)
  for (let i = 0; i < 400 && !test(d); i++) d = addDays(d, 1)
  return d
}

function rollForwardTo(date: Date, test: (d: Date) => boolean): Date {
  let d = date
  for (let i = 0; i < 400 && !test(d); i++) d = addDays(d, 1)
  return d
}

export function countDeadline(availableIso: string, days: number, unit: DeadlineUnit) {
  const available = parse(availableIso)
  const publication = nextWhere(available, isBusinessDay)
  if (unit === "corridos") {
    const start = addDays(publication, 1)
    const due = rollForwardTo(addDays(publication, days), isBusinessDay)
    return { publicationDate: fmt(publication), startDate: fmt(start), dueDate: fmt(due) }
  }
  const start = nextWhere(publication, isCountingDay)
  let due = start
  for (let counted = 1; counted < days; counted++) due = nextWhere(due, isCountingDay)
  return { publicationDate: fmt(publication), startDate: fmt(start), dueDate: fmt(due) }
}

const NUMBER_WORDS: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, "três": 3, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9,
  dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17,
  dezoito: 18, dezenove: 19, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60,
}

function wordToNumber(raw: string): number | null {
  const t = raw.toLocaleLowerCase("pt-BR").trim()
  if (/^\d{1,3}$/.test(t)) return Number(t)
  const parts = t.split(/\s+e\s+/)
  let total = 0
  for (const p of parts) {
    const v = NUMBER_WORDS[p.trim()]
    if (v === undefined) return null
    total += v
  }
  return total || null
}

const NUM = "(\\d{1,3}|(?:vinte|trinta|quarenta|cinquenta|sessenta)(?:\\s+e\\s+[a-zçê]+)?|[a-zçê]+)"

/** Prazos escritos no texto: "prazo de 15 (quinze) dias", "manifeste-se em 5 dias", "em 48 horas". */
export function findTextDeadlines(text: string): { days: number; unit: DeadlineUnit; hours?: number }[] {
  const t = String(text || "").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ")
  const re = new RegExp(`\\b(?:prazo(?:\\s+(?:comum|legal|sucessivo|improrrog[aá]vel|derradeiro))?\\s+de|no\\s+prazo\\s+de|em|dentro\\s+de)\\s+${NUM}\\s*(?:\\([a-zçê\\s]+\\)\\s*)?(dias?|horas?)(\\s+(?:[úu]teis|corridos))?`, "g")
  const out: { days: number; unit: DeadlineUnit; hours?: number }[] = []
  for (const m of t.matchAll(re)) {
    const n = wordToNumber(m[1])
    if (!n || n > 120) continue
    if (m[2].startsWith("hora")) {
      out.push({ days: Math.max(1, Math.ceil(n / 24)), unit: "corridos", hours: n })
    } else {
      out.push({ days: n, unit: /corridos/.test(m[3] || "") ? "corridos" : "uteis" })
    }
  }
  return out
}

export function detectArea(input: Pick<DeadlineInput, "court" | "judgingBody" | "className" | "text">): DeadlineArea {
  const court = String(input.court || "").toUpperCase()
  const where = `${input.className || ""} ${input.judgingBody || ""}`
  if (/^(TRT|TST)/.test(court)) return "trabalho"
  if (/criminal|penal|inqu[ée]rito|j[úu]ri|crime|execu[çc][ãa]o penal|viol[êe]ncia dom[ée]stica/i.test(where)) return "penal"
  if (/juizado/i.test(where)) return "juizado"
  return "civel"
}

type Probable = { label: string; days: number; unit: DeadlineUnit }

/** A publicação manda a parte fazer algo (manifestar-se, juntar, recolher custas…). */
export function asksPartyToAct(text: string): boolean {
  return /\b(manifest(e|em|ar)-se|manifestação|intime-se (a|o|as|os) (parte|autor|réu|ré|requerente|requerid|exequente|executad|embargante|embargad|apelante|apelad)|junte|juntar|recolh|apresent(e|ar)|especifi(que|car)|providenci|regularize|emende|comprove|indique|cumpra|diga|fale)/i.test(text)
}

function probableFor(kind: string, area: DeadlineArea, text = ""): Probable[] {
  const uteis = (label: string, days: number): Probable => ({ label, days, unit: "uteis" })
  const corridos = (label: string, days: number): Probable => ({ label, days, unit: "corridos" })
  if (kind === "sentenca") {
    if (area === "penal") return [corridos("Embargos de declaração (CPP art. 382)", 2), corridos("Apelação (CPP art. 593)", 5)]
    if (area === "trabalho") return [uteis("Embargos de declaração (CLT art. 897-A)", 5), uteis("Recurso ordinário (CLT art. 895)", 8)]
    if (area === "juizado") return [uteis("Embargos de declaração (Lei 9.099 art. 49)", 5), uteis("Recurso inominado (Lei 9.099 art. 42)", 10)]
    return [uteis("Embargos de declaração (CPC art. 1.023)", 5), uteis("Apelação (CPC art. 1.003, § 5º)", 15)]
  }
  if (kind === "acordao") {
    if (area === "penal") return [corridos("Embargos de declaração (CPP art. 619)", 2), corridos("Recurso especial ou extraordinário", 15)]
    if (area === "trabalho") return [uteis("Embargos de declaração (CLT art. 897-A)", 5), uteis("Recurso de revista (CLT art. 896)", 8)]
    return [uteis("Embargos de declaração (CPC art. 1.023)", 5), uteis("Recurso especial ou extraordinário (CPC art. 1.003, § 5º)", 15)]
  }
  if (kind === "decisao") {
    if (area === "penal") return [corridos("Embargos de declaração", 2)]
    if (area === "trabalho") return [uteis("Embargos de declaração (CLT art. 897-A)", 5)]
    if (area === "juizado") return [uteis("Embargos de declaração (Lei 9.099 art. 49)", 5)]
    return [uteis("Embargos de declaração (CPC art. 1.023)", 5), uteis("Agravo de instrumento, se cabível (CPC art. 1.015)", 15)]
  }
  // Despacho ou intimação que manda a parte agir, sem prazo escrito: prazo geral de 5 dias.
  if (area !== "penal" && asksPartyToAct(text)) {
    if (area === "trabalho") return [uteis("Prazo geral de 5 dias (CPC art. 218, § 3º, aplicado na Justiça do Trabalho)", 5)]
    return [uteis("Prazo geral de 5 dias, se o juiz não fixou outro (CPC art. 218, § 3º)", 5)]
  }
  return []
}

/**
 * Prazo a partir de uma publicação. Devolve null quando não há data de disponibilização
 * ou quando nem o texto nem o tipo do ato indicam um prazo.
 */
export function computeDeadline(input: DeadlineInput): DeadlineInfo | null {
  const availableDate = toIsoDate(input.availableDate)
  if (!availableDate) return null
  const area = detectArea(input)
  const caveats: string[] = []

  const options: { label: string; days: number; unit: DeadlineUnit; basis: "texto" | "provavel" }[] = []
  for (const found of findTextDeadlines(input.text)) {
    const unit: DeadlineUnit = area === "penal" ? "corridos" : found.unit
    const label = found.hours ? `Prazo de ${found.hours} horas indicado na publicação` : `Prazo de ${found.days} dias indicado na publicação`
    if (found.hours) caveats.push("Prazo em horas: conta-se minuto a minuto a partir da intimação. Confira o horário exato no tribunal.")
    options.push({ label, days: found.days, unit, basis: "texto" })
  }
  const textOptions = options.length
  for (const p of probableFor(String(input.kind || ""), area, input.text)) {
    // O prazo geral só entra quando a publicação não traz nenhum prazo escrito.
    if (textOptions && /Prazo geral/.test(p.label)) continue
    options.push({ ...p, basis: "provavel" })
  }
  if (!options.length) return null

  const unique = options.filter((o, i, arr) => arr.findIndex((x) => x.days === o.days && x.unit === o.unit) === i)
  const counted = unique.map((o) => ({ ...o, ...countDeadline(availableDate, o.days, o.unit) }))
  // O principal é o prazo escrito na publicação; sem ele, o mais curto entre os prováveis.
  const fromText = counted.filter((o) => o.basis === "texto").sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  const sorted = fromText.length ? fromText : [...counted].sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  const main = sorted[0]
  const alternatives = counted
    .filter((o) => o !== main)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .map((o) => ({ label: o.label, days: o.days, unit: o.unit, dueDate: o.dueDate }))

  if (main.basis === "provavel") caveats.push("A publicação não traz o prazo por escrito: este é o prazo provável para o tipo de ato. Confira se cabe e se já não correu.")
  if (area === "penal") caveats.push("Processo penal: dias corridos, sem a suspensão de 20/12 a 20/1 (há exceções no art. 798-A do CPP). Mostramos a contagem mais curta.")
  if (/fazenda p[úu]blica|minist[ée]rio p[úu]blico|defensoria|\buni[ãa]o\b|\binss\b|autarquia|munic[íi]pio de|estado d[eo]/i.test(input.text)) {
    caveats.push("Se você representa Fazenda Pública, Ministério Público ou Defensoria, o prazo é em dobro (CPC arts. 180, 183 e 186).")
  }
  caveats.push("Não pulamos feriados locais, Carnaval nem Sexta-feira Santa: se o tribunal fechar, o prazo real vai além da data mostrada. Confirme no sistema do tribunal.")

  return {
    area,
    basis: main.basis,
    label: main.label,
    days: main.days,
    unit: main.unit,
    availableDate,
    publicationDate: main.publicationDate,
    startDate: main.startDate,
    dueDate: main.dueDate,
    alternatives,
    caveats,
  }
}

export function formatBrDate(iso: string | null | undefined): string {
  const d = toIsoDate(iso)
  return d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : ""
}

export function describeDeadline(info: DeadlineInfo): string {
  const unit = info.unit === "uteis" ? "dias úteis" : "dias corridos"
  return `até ${formatBrDate(info.dueDate)} (${info.days} ${unit} — ${info.label})`
}
