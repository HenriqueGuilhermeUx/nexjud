/**
 * Client do "Seu Direito by NexJud" — IA jurídica gratuita dentro do NexJud Companion.
 *
 * Consome a edge function `seu-direito` (POST {SUPABASE_URL}/functions/v1/seu-direito),
 * criada pela frente web — este client NÃO cria outra function, só segue o contrato:
 *
 *   ask:  { question, topic?, channel: "app", anonymous_id }
 *   ->    { answer: { o_que_a_lei_diz, o_que_significa, proximos_passos },
 *           sources: [{ type: "lei" | "decisao", ref, url? }],
 *           topic, sensitive, needs_human, remaining_today }
 *   lead: { action: "lead", name, contact, topic, region?, question_id, consent }
 *   ->    { status: "novo", routing_mode: "internal" } (fase 1: triagem interna)
 *
 * Guardrails (spec workspace/proactivity/ecossistema-ia-juridica-especificacao.md):
 * - a IA informa e organiza; não é advogada e não substitui consulta jurídica.
 * - nunca promete resultado, prazo certo ou valor; sem fonte real, não cita lei nem decisão.
 * - pergunta sensível (criminal, violência, urgência) não recebe resposta automática:
 *   o client devolve needsHuman=true e a tela encaminha para atendimento humano.
 * - nada de dado inventado: o client só repassa o que a function devolveu.
 *
 * O client é puro e testável: transporte (invoke) e armazenamento são injetáveis.
 * Em produção os defaults usam o supabase client do app e o AsyncStorage.
 */

export const SEU_DIREITO_FUNCTION = "seu-direito"

/** Perguntas gratuitas por dia, sem cadastro (decisão do Henrique, 10/12). */
export const FREE_DAILY_LIMIT = 3

export const ANONYMOUS_ID_KEY = "seu-direito:anonymous-id"
export const DAILY_COUNT_KEY = "seu-direito:daily-count"
export const REGISTERED_IDENTITY_KEY = "seu-direito:registered-identity"

export type SeuDireitoTopic =
  | "trabalho"
  | "consumidor"
  | "familia"
  | "inss"
  | "dividas"
  | "transito"

export const SEU_DIREITO_TOPICS: ReadonlyArray<{
  id: SeuDireitoTopic
  label: string
  hint: string
}> = [
  { id: "trabalho", label: "Trabalho", hint: "Ex.: fui demitido sem justa causa. O que recebo?" },
  { id: "consumidor", label: "Consumidor", hint: "Ex.: comprei um produto com defeito e a loja não troca." },
  { id: "familia", label: "Família", hint: "Ex.: como funciona a pensão alimentícia?" },
  { id: "inss", label: "INSS / Previdência", hint: "Ex.: quando posso me aposentar?" },
  { id: "dividas", label: "Dívidas e nome sujo", hint: "Ex.: meu nome está negativado por uma dívida antiga." },
  { id: "transito", label: "Trânsito", hint: "Ex.: recebi uma multa. Como recorro?" },
]

export function isSeuDireitoTopic(value: unknown): value is SeuDireitoTopic {
  return (
    typeof value === "string" &&
    (SEU_DIREITO_TOPICS as ReadonlyArray<{ id: string }>).some((t) => t.id === value)
  )
}

export type SeuDireitoSource = {
  type: "lei" | "decisao"
  ref: string
  url?: string
}

export type SeuDireitoAnswer = {
  o_que_a_lei_diz: string
  o_que_significa: string
  proximos_passos: string
}

export type SeuDireitoResult = {
  /** null quando needsHuman/sensitive: não há resposta automática. */
  answer: SeuDireitoAnswer | null
  sources: SeuDireitoSource[]
  topic: SeuDireitoTopic | null
  sensitive: boolean
  needsHuman: boolean
  /** null quando a function não informou (o contador local passa a valer). */
  remainingToday: number | null
  /** Presente só se a function devolver question_id/id (para vincular o lead). */
  questionId?: string
}

export type SeuDireitoLeadResult = {
  status: string
  routingMode: string
}

/** Assinatura mínima do transporte: igual ao retorno de supabase.functions.invoke. */
export type SeuDireitoInvoke = (body: Record<string, unknown>) => Promise<{
  data: unknown
  error: unknown
}>

export type SeuDireitoStorage = {
  getItem(key: string): Promise<string | null>
  setItem(key: string, value: string): Promise<void>
}

export type SeuDireitoDeps = {
  invoke?: SeuDireitoInvoke
  storage?: SeuDireitoStorage
}

export class SeuDireitoError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "SeuDireitoError"
  }
}

/** Limite diário gratuito atingido — a tela abre o cadastro (nome + e-mail). */
export class SeuDireitoLimitError extends SeuDireitoError {
  constructor(message = "Você usou suas 3 perguntas gratuitas de hoje. Cadastre-se para continuar.") {
    super(message)
    this.name = "SeuDireitoLimitError"
  }
}

function todayKey(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0")
  const day = String(now.getDate()).padStart(2, "0")
  return `${now.getFullYear()}-${month}-${day}`
}

function generateAnonymousId(): string {
  const hex = () => Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0")
  return `sd-${hex()}-${hex()}-${hex()}`
}

async function defaultInvoke(body: Record<string, unknown>): Promise<{ data: unknown; error: unknown }> {
  const { supabase } = await import("../lib/supabase")
  const { data, error } = await supabase.functions.invoke(SEU_DIREITO_FUNCTION, { body })
  return { data, error }
}

async function defaultStorage(): Promise<SeuDireitoStorage> {
  const mod = await import("@react-native-async-storage/async-storage")
  return mod.default
}

async function resolveDeps(deps: SeuDireitoDeps = {}): Promise<{
  invoke: SeuDireitoInvoke
  storage: SeuDireitoStorage
}> {
  return {
    invoke: deps.invoke ?? defaultInvoke,
    storage: deps.storage ?? (await defaultStorage()),
  }
}

function readStatus(value: unknown): number | null {
  if (!value || typeof value !== "object") return null
  const record = value as Record<string, unknown>
  if (typeof record.status === "number") return record.status
  if (typeof record.code === "number") return record.code
  const context = record.context as Record<string, unknown> | undefined
  if (context && typeof context.status === "number") return context.status
  return null
}

function readText(value: unknown): string {
  if (!value || typeof value !== "object") return ""
  const record = value as Record<string, unknown>
  const parts = [record.message, record.code, record.error]
    .filter((v): v is string => typeof v === "string")
    .join(" ")
  return parts
}

function payloadSignalsLimit(data: unknown): boolean {
  if (!data || typeof data !== "object") return false
  const record = data as Record<string, unknown>
  const code = record.code ?? record.error
  if (typeof code === "string" && /limit|limite|quota|too[_-]?many/i.test(code)) return true
  if (code && typeof code === "object") {
    const inner = code as Record<string, unknown>
    if (typeof inner.code === "string" && /limit|limite|quota|too[_-]?many/i.test(inner.code)) return true
  }
  if (typeof record.remaining_today === "number" && record.remaining_today <= 0 && record.error) return true
  return false
}

/** Classifica um erro de invoke (HTTP 429, code de limite ou mensagem) como limite. */
export function isLimitSignal(error: unknown, data: unknown): boolean {
  if (payloadSignalsLimit(data)) return true
  if (readStatus(error) === 429) return true
  if (/429|too many requests|daily limit|limite (diário|de perguntas)|limite atingido/i.test(readText(error))) return true
  if (readStatus(data) === 429) return true
  return false
}

function isValidSource(value: unknown): value is SeuDireitoSource {
  if (!value || typeof value !== "object") return false
  const record = value as Record<string, unknown>
  if (record.type !== "lei" && record.type !== "decisao") return false
  if (typeof record.ref !== "string" || !record.ref.trim()) return false
  return true
}

/**
 * Valida a resposta da function. Lança SeuDireitoError quando o payload está
 * malformado e SeuDireitoLimitError quando a function sinaliza limite no corpo.
 * Fontes malformadas são descartadas (nunca inventadas nem completadas).
 */
export function parseAskResponse(data: unknown): SeuDireitoResult {
  if (!data || typeof data !== "object") {
    throw new SeuDireitoError("Resposta inválida da IA. Tente novamente.")
  }
  if (payloadSignalsLimit(data)) {
    throw new SeuDireitoLimitError()
  }
  const record = data as Record<string, unknown>
  const sensitive = record.sensitive === true
  const needsHuman = record.needs_human === true || sensitive

  let answer: SeuDireitoAnswer | null = null
  if (!needsHuman) {
    const raw = record.answer
    if (!raw || typeof raw !== "object") {
      throw new SeuDireitoError("Resposta inválida da IA: a resposta veio incompleta.")
    }
    const parts = raw as Record<string, unknown>
    const lei = parts.o_que_a_lei_diz
    const significa = parts.o_que_significa
    const passos = parts.proximos_passos
    if (
      typeof lei !== "string" || !lei.trim() ||
      typeof significa !== "string" || !significa.trim() ||
      typeof passos !== "string" || !passos.trim()
    ) {
      throw new SeuDireitoError("Resposta inválida da IA: a resposta veio incompleta.")
    }
    answer = { o_que_a_lei_diz: lei, o_que_significa: significa, proximos_passos: passos }
  }

  const sources = Array.isArray(record.sources)
    ? (record.sources.filter(isValidSource) as SeuDireitoSource[])
    : []
  const topic = isSeuDireitoTopic(record.topic) ? record.topic : null
  const remainingToday =
    typeof record.remaining_today === "number" && Number.isFinite(record.remaining_today)
      ? Math.max(0, Math.floor(record.remaining_today))
      : null
  const questionId =
    typeof record.question_id === "string" && record.question_id
      ? record.question_id
      : typeof record.id === "string" && record.id
        ? record.id
        : undefined

  return { answer, sources, topic, sensitive, needsHuman, remainingToday, questionId }
}

/** Device id anônimo persistido — o que vincula as 3 perguntas gratuitas do dia. */
export async function getAnonymousId(deps: SeuDireitoDeps = {}): Promise<string> {
  const { storage } = await resolveDeps(deps)
  const existing = await storage.getItem(ANONYMOUS_ID_KEY).catch(() => null)
  if (existing) return existing
  const created = generateAnonymousId()
  await storage.setItem(ANONYMOUS_ID_KEY, created).catch(() => undefined)
  return created
}

type DailyUsage = { date: string; used: number }

export async function getDailyUsage(
  deps: SeuDireitoDeps = {},
  now: Date = new Date(),
): Promise<DailyUsage> {
  const { storage } = await resolveDeps(deps)
  const today = todayKey(now)
  try {
    const raw = await storage.getItem(DAILY_COUNT_KEY)
    if (!raw) return { date: today, used: 0 }
    const parsed = JSON.parse(raw) as Partial<DailyUsage>
    if (parsed.date === today && typeof parsed.used === "number") {
      return { date: today, used: Math.max(0, Math.floor(parsed.used)) }
    }
    return { date: today, used: 0 }
  } catch {
    return { date: today, used: 0 }
  }
}

async function saveDailyUsage(
  storage: SeuDireitoStorage,
  usage: DailyUsage,
): Promise<void> {
  await storage.setItem(DAILY_COUNT_KEY, JSON.stringify(usage)).catch(() => undefined)
}

/** Perguntas gratuitas restantes hoje, pelo contador local. */
export async function getRemainingToday(
  deps: SeuDireitoDeps = {},
  now: Date = new Date(),
): Promise<number> {
  const { used } = await getDailyUsage(deps, now)
  return Math.max(0, FREE_DAILY_LIMIT - used)
}

/**
 * Reconcilia o contador local com o remaining_today da API (a API é a fonte
 * da verdade; o local só evita uma chamada quando o limite já estourou).
 */
export async function reconcileRemainingToday(
  deps: SeuDireitoDeps = {},
  apiRemaining: number,
  now: Date = new Date(),
): Promise<number> {
  const { storage } = await resolveDeps(deps)
  const clamped = Math.max(0, Math.min(FREE_DAILY_LIMIT, Math.floor(apiRemaining)))
  const used = FREE_DAILY_LIMIT - clamped
  await saveDailyUsage(storage, { date: todayKey(now), used })
  return clamped
}

export async function askQuestion(
  deps: SeuDireitoDeps,
  input: { question: string; topic?: SeuDireitoTopic | null },
): Promise<SeuDireitoResult> {
  const question = input.question.trim()
  if (question.length < 3) {
    throw new SeuDireitoError("Escreva sua dúvida com um pouco mais de detalhe.")
  }
  if (input.topic != null && !isSeuDireitoTopic(input.topic)) {
    throw new SeuDireitoError("Tema inválido. Escolha um dos 6 temas.")
  }
  const { invoke, storage } = await resolveDeps(deps)
  const anonymousId = await getAnonymousId({ storage })
  const body: Record<string, unknown> = {
    question,
    channel: "app",
    anonymous_id: anonymousId,
  }
  if (input.topic) body.topic = input.topic

  let data: unknown
  let error: unknown
  try {
    ;({ data, error } = await invoke(body))
  } catch (caught) {
    error = caught
    data = null
  }
  if (error || isLimitSignal(error, data)) {
    if (isLimitSignal(error, data)) throw new SeuDireitoLimitError()
    throw new SeuDireitoError(
      "Não foi possível responder agora. Verifique sua conexão e tente novamente.",
    )
  }
  const result = parseAskResponse(data)
  // Contador local: a API manda; se não mandar, conta esta pergunta.
  if (result.remainingToday != null) {
    const remaining = await reconcileRemainingToday({ storage }, result.remainingToday)
    return { ...result, remainingToday: remaining }
  }
  const usage = await getDailyUsage({ storage })
  const next: DailyUsage = { date: usage.date, used: usage.used + 1 }
  await saveDailyUsage(storage, next)
  return { ...result, remainingToday: Math.max(0, FREE_DAILY_LIMIT - next.used) }
}

export type SeuDireitoLeadInput = {
  name: string
  /** E-mail ou WhatsApp. */
  contact: string
  topic: SeuDireitoTopic
  /** UF/região — campo da fase 2 (rodízio por região); opcional no v1. */
  region?: string
  questionId?: string
  /** Consentimento explícito (LGPD): obrigatório. */
  consent: boolean
}

/**
 * Envia o lead para triagem interna (fase 1). A function responde
 * status "novo" e routing_mode "internal" — sem repasse externo no v1.
 */
export async function submitLead(
  deps: SeuDireitoDeps,
  input: SeuDireitoLeadInput,
): Promise<SeuDireitoLeadResult> {
  const name = input.name.trim()
  const contact = input.contact.trim()
  if (name.length < 2) throw new SeuDireitoError("Informe seu nome.")
  if (contact.length < 5) throw new SeuDireitoError("Informe um e-mail ou WhatsApp válido.")
  if (!isSeuDireitoTopic(input.topic)) {
    throw new SeuDireitoError("Escolha a área do direito do seu caso.")
  }
  if (!input.consent) {
    throw new SeuDireitoError("É preciso autorizar o contato para enviar.")
  }
  const { invoke, storage } = await resolveDeps(deps)
  const anonymousId = await getAnonymousId({ storage })
  const body: Record<string, unknown> = {
    action: "lead",
    anonymous_id: anonymousId,
    name,
    contact,
    topic: input.topic,
    consent: true,
  }
  if (input.region?.trim()) body.region = input.region.trim()
  if (input.questionId) body.question_id = input.questionId

  let data: unknown
  let error: unknown
  try {
    ;({ data, error } = await invoke(body))
  } catch (caught) {
    error = caught
    data = null
  }
  if (error) {
    throw new SeuDireitoError("Não foi possível enviar agora. Tente novamente.")
  }
  const record = (data && typeof data === "object" ? data : {}) as Record<string, unknown>
  return {
    status: typeof record.status === "string" ? record.status : "novo",
    routingMode: typeof record.routing_mode === "string" ? record.routing_mode : "internal",
  }
}

export type RegisteredIdentity = { name: string; email: string }

export async function getRegisteredIdentity(
  deps: SeuDireitoDeps = {},
): Promise<RegisteredIdentity | null> {
  const { storage } = await resolveDeps(deps)
  try {
    const raw = await storage.getItem(REGISTERED_IDENTITY_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<RegisteredIdentity>
    if (typeof parsed.name === "string" && typeof parsed.email === "string") {
      return { name: parsed.name, email: parsed.email }
    }
    return null
  } catch {
    return null
  }
}

export async function saveRegisteredIdentity(
  deps: SeuDireitoDeps,
  identity: RegisteredIdentity,
): Promise<void> {
  const { storage } = await resolveDeps(deps)
  await storage
    .setItem(REGISTERED_IDENTITY_KEY, JSON.stringify(identity))
    .catch(() => undefined)
}
