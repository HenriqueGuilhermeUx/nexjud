// "Seu Direito by NexJud" — lógica pura (sem imports Deno).
// Usada pela Edge Function supabase/functions/seu-direito/index.ts e
// testada por supabase/functions/seu-direito/logic.test.ts (vitest).
// O servidor é a única autoridade: o cliente web só espelha os temas.

export const DAILY_FREE_LIMIT = 3
/** Limite diário de quem fez o cadastro (nome + e-mail) após o limite grátis. */
export const DAILY_REGISTERED_LIMIT = 6
export const MAX_QUESTION_CHARS = 1000
export const MIN_QUESTION_CHARS = 10
export const MAX_LEADS_PER_DAY = 5
/** Anti-abuso: teto por IP/dia (trocar de browser ID não zera o limite). */
export const MAX_QUESTIONS_PER_IP_PER_DAY = 12
/** Anti-abuso: teto global diário padrão (protege a conta do modelo); env pode ajustar. */
export const DEFAULT_GLOBAL_DAILY_CAP = 300
export const MAX_LEADS_PER_IP_PER_DAY = 10

export type SeuDireitoTopicId =
  | "trabalho"
  | "consumidor"
  | "familia"
  | "inss"
  | "dividas"
  | "transito"
  | "outro"

export const SEU_DIREITO_TOPICS: {
  id: SeuDireitoTopicId
  label: string
  hint: string
  keywords: string[]
}[] = [
  {
    id: "trabalho",
    label: "Trabalho",
    hint: "Demissão, horas extras, férias, aviso prévio, FGTS",
    keywords: [
      "trabalh", "clt", "demit", "demissão", "rescis", "fgts", "férias",
      "ferias", "aviso prévio", "aviso previo", "hora extra", "salário",
      "salario", "empregad", "patrão", "patrao", "chefe", "carteira assinada",
      "justa causa", "seguro-desemprego", "seguro desemprego", "13º",
      "décimo terceiro", "decimo terceiro", "banco de horas", "insalubridade",
      "periculosidade", "estágio", "estagio",
    ],
  },
  {
    id: "consumidor",
    label: "Consumidor",
    hint: "Compra com defeito, cobrança indevida, atraso de voo, cancelamento",
    keywords: [
      "consumidor", "compra", "defeito", "cobrança indevida", "cobranca indevida",
      "produto", "loja", "atraso de voo", "voo cancelado", "cancelamento",
      "garantia", "troca", "reembolso", "estorno", "cartão", "cartao",
      "fatura", "plano de saúde", "plano de saude", "operadora", "internet",
      "banco", "empréstimo", "emprestimo", "financiamento", "cdc",
    ],
  },
  {
    id: "familia",
    label: "Família",
    hint: "Pensão, guarda, divórcio",
    keywords: [
      "pensão", "pensao", "guarda", "divórcio", "divorcio", "filho",
      "filha", "casamento", "separação", "separacao", "união estável",
      "uniao estavel", "visita", "alimentos", "inventário", "inventario",
      "herança", "heranca", "adoção", "adocao",
    ],
  },
  {
    id: "inss",
    label: "INSS / Previdência",
    hint: "Aposentadoria, auxílio, revisão",
    keywords: [
      "inss", "aposentadoria", "aposentad", "auxílio", "auxilio", "benefício",
      "beneficio", "previdência", "previdencia", "revisão", "revisao",
      "loas", "bpp", "auxílio-doença", "auxilio-doenca", "pensão por morte",
      "pensao por morte", "tempo de contribuição", "tempo de contribuicao",
      "perícia", "pericia", "meu inss",
    ],
  },
  {
    id: "dividas",
    label: "Dívidas e nome sujo",
    hint: "Negociação, cobrança abusiva, prescrição",
    keywords: [
      "dívida", "divida", "nome sujo", "spc", "serasa", "negativ", "protesto",
      "cobrança", "cobranca", "negociação", "negociacao", "prescrição",
      "prescricao", "cadastro", "score", "renegociar", "parcela",
      "cartão de crédito", "cartao de credito", "cheque especial",
    ],
  },
  {
    id: "transito",
    label: "Trânsito",
    hint: "Multas, CNH, recurso",
    keywords: [
      "multa", "cnh", "habilitação", "habilitacao", "trânsito", "transito",
      "recurso", "infração", "infracao", "carteira de motorista",
      "pontos na carteira", "suspensão", "suspensao", "detran", "veículo",
      "veiculo", "acidente de trânsito", "acidente de transito",
    ],
  },
]

export const TOPIC_IDS = SEU_DIREITO_TOPICS.map((t) => t.id)

export function isKnownTopic(value: string | null | undefined): value is SeuDireitoTopicId {
  return TOPIC_IDS.includes(value as SeuDireitoTopicId)
}

/** Classifica a pergunta num dos 6 temas; cai em "outro" sem sinal claro. */
export function classifyTopic(question: string, hint?: string | null): SeuDireitoTopicId {
  if (hint && isKnownTopic(hint)) return hint
  const q = normalizeText(question)
  let best: SeuDireitoTopicId = "outro"
  let bestScore = 0
  for (const topic of SEU_DIREITO_TOPICS) {
    let score = 0
    for (const keyword of topic.keywords) {
      // Keywords têm acento; a pergunta é normalizada sem acento.
      if (q.includes(normalizeText(keyword))) score += keyword.length > 6 ? 2 : 1
    }
    if (score > bestScore) {
      bestScore = score
      best = topic.id
    }
  }
  return best
}

export type SensitivityReason = "criminal" | "violencia_domestica" | "urgencia"

export type Sensitivity = {
  sensitive: boolean
  reason: SensitivityReason | null
  matched: string[]
}

const SENSITIVE_PATTERNS: { reason: SensitivityReason; keywords: string[] }[] = [
  {
    reason: "violencia_domestica",
    keywords: [
      "violência doméstica", "violencia domestica", "maria da penha",
      "medida protetiva", "marido me bate", "meu marido me agred",
      "companheiro me agride", "companheiro me bate", "ele me bate",
      "ele me agrediu", "agressão em casa", "agressao em casa",
      "violência contra a mulher", "violencia contra a mulher",
      "meu ex me ameaçou", "meu ex me ameacou",
    ],
  },
  {
    reason: "criminal",
    keywords: [
      "homicídio", "homicidio", "assassinato", "estupro", "abuso sexual",
      "tráfico de drogas", "trafico de drogas", "sequestro", "extorsão",
      "extorsao", "roubo", "furto", "assalto", "fui preso", "estou preso",
      "mandado de prisão", "mandado de prisao", "delegacia",
      "boletim de ocorrência", "boletim de ocorrencia", "inquérito policial",
      "inquerito policial", "prisão preventiva", "prisao preventiva",
      "crime", "criminal", "denúncia crime", "denuncia crime",
    ],
  },
  {
    reason: "urgencia",
    keywords: [
      "urgente", "emergência", "emergencia", "estão me prendendo",
      "estao me prendendo", "oficial de justiça na porta",
      "despejo hoje", "despejo amanhã", "despejo amanha",
      "audiência hoje", "audiencia hoje", "audiência amanhã",
      "audiencia amanha", "prazo vence hoje", "prazo vence amanhã",
      "prazo vence amanha", "reintegração de posse hoje",
      "reintegracao de posse hoje", "vou ser despejado hoje",
      "estou sendo despejado",
    ],
  },
]

export const SENSITIVE_MESSAGES: Record<SensitivityReason, string> = {
  violencia_domestica:
    "Esse assunto precisa de atendimento humano, não de resposta automática. Se você está em risco agora, ligue 190 (emergência) ou 180 (Central de Atendimento à Mulher). Procure também a Delegacia da Mulher ou a Defensoria Pública da sua cidade — o atendimento é gratuito.",
  criminal:
    "Assuntos criminais precisam de atendimento humano, não de resposta automática. Procure um advogado criminalista ou a Defensoria Pública da sua cidade — o atendimento é gratuito para quem não pode pagar.",
  urgencia:
    "Isso parece urgente e precisa de atendimento humano, não de resposta automática. Se houver risco imediato, ligue 190. Deixe seus dados no formulário abaixo que nossa triagem entra em contato o quanto antes.",
}

/**
 * Detecta temas sensíveis: criminal, violência doméstica ou urgência.
 * Pergunta sensível NÃO recebe resposta automática — vai para humano.
 */
export function detectSensitivity(question: string): Sensitivity {
  const q = normalizeText(question)
  for (const group of SENSITIVE_PATTERNS) {
    const matched = group.keywords.filter((k) => q.includes(normalizeText(k)))
    if (matched.length > 0) {
      return { sensitive: true, reason: group.reason, matched }
    }
  }
  return { sensitive: false, reason: null, matched: [] }
}

/** Número CNJ (20 dígitos) na pergunta: análise de processo específico. */
export function detectCnjInQuestion(question: string): string | null {
  const digits = String(question || "").replace(/\D/g, "")
  if (digits.length < 20) return null
  const match = String(question).match(/\d{7}-?\d{2}\.?\d{4}\.?\d\.?\d{2}\.?\d{4}/)
  if (match) return match[0]
  // 20 dígitos corridos também valem como CNJ colado na pergunta.
  const run = String(question).match(/\d{20}/)
  return run ? run[0] : null
}

export function normalizeText(value: string): string {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
}

/** anonymous_id: identificador anônimo do navegador (uuid ou token opaco). */
export function normalizeAnonymousId(value: unknown): string | null {
  const id = String(value || "").trim()
  if (id.length < 8 || id.length > 64) return null
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return null
  return id
}

export function remainingToday(used: number, limit: number = DAILY_FREE_LIMIT): number {
  return Math.max(0, limit - Math.max(0, used))
}

export function isLimitReached(used: number, limit: number = DAILY_FREE_LIMIT): boolean {
  return used >= limit
}

/**
 * Início do dia atual em America/Sao_Paulo (UTC-3, sem horário de verão
 * no Brasil desde 2019), em ISO. O limite de 3/dia conta por dia brasileiro.
 */
export function saoPauloDayStartIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now)
  const get = (type: string) => parts.find((p) => p.type === type)?.value || ""
  return `${get("year")}-${get("month")}-${get("day")}T00:00:00-03:00`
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
  sources: SeuDireitoSource[]
  has_foundation: boolean
}

export type AnswerValidation = { ok: boolean; errors: string[] }

/**
 * Valida o formato da resposta do LLM (contrato da função):
 * 3 partes não vazias + fontes coerentes com has_foundation.
 * Fundamento ou silêncio: sem fundamento real, sources tem que estar vazio.
 */
export function validateAnswer(value: unknown): AnswerValidation {
  const errors: string[] = []
  const v = (value || {}) as Record<string, unknown>
  for (const field of ["o_que_a_lei_diz", "o_que_significa", "proximos_passos"] as const) {
    const text = String(v[field] || "").trim()
    if (text.length < 20) errors.push(`${field} ausente ou curto demais`)
    if (text.length > 3000) errors.push(`${field} longo demais`)
  }
  if (!Array.isArray(v.sources)) {
    errors.push("sources precisa ser uma lista")
  } else {
    for (const s of v.sources as unknown[]) {
      const src = (s || {}) as Record<string, unknown>
      if (src.type !== "lei" && src.type !== "decisao") errors.push("fonte com type inválido")
      if (String(src.ref || "").trim().length < 3) errors.push("fonte sem referência")
      if (typeof src.url === "string" && src.url && !/^https:\/\//.test(src.url)) {
        errors.push("fonte com url inválida")
      }
    }
    if (v.has_foundation === false && (v.sources as unknown[]).length > 0) {
      errors.push("has_foundation false mas há fontes listadas")
    }
    if (v.has_foundation === true && (v.sources as unknown[]).length === 0) {
      errors.push("has_foundation true mas nenhuma fonte listada")
    }
  }
  if (typeof v.has_foundation !== "boolean") errors.push("has_foundation precisa ser booleano")
  return { ok: errors.length === 0, errors }
}

/**
 * Fonte só é exibida se for verificável: URL https em domínio oficial
 * (planalto.gov.br, *.gov.br, *.jus.br). Fonte fora disso é removida e,
 * se não sobrar nenhuma, a resposta vira "sem fundamento" — nunca
 * prometemos grounding que não existe.
 */
export function isOfficialSourceUrl(url: unknown): boolean {
  if (typeof url !== "string" || !url) return false
  try {
    const u = new URL(url)
    return u.protocol === "https:" &&
      (u.hostname === "planalto.gov.br" || u.hostname.endsWith(".gov.br") || u.hostname.endsWith(".jus.br"))
  } catch {
    return false
  }
}

export function sanitizeAnswerSources(answer: SeuDireitoAnswer): SeuDireitoAnswer {
  const sources = (answer.sources || []).filter(
    (s) => (s.type === "lei" || s.type === "decisao") && String(s.ref || "").trim().length >= 3 && isOfficialSourceUrl(s.url),
  )
  if (sources.length === 0) return { ...answer, sources: [], has_foundation: false }
  return { ...answer, sources, has_foundation: true }
}

// Promessas proibidas (guardrail + regra da OAB): chance, prazo certo, valor.
const FORBIDDEN_PROMISE_PATTERNS: RegExp[] = [
  /\b\d{1,3}\s*%\s*(de\s+)?(chance|probabilidade|vitoria|vitória)/i,
  /voce vai ganhar/i,
  /você vai ganhar/i,
  /garantimos que voce/i,
  /garantimos que você/i,
  /prazo certo de \d+/i,
  /valor (certo|garantido) de indeniza/i,
  /indenização de r\$\s?[\d.,]+/i,
  /indenizacao de r\$\s?[\d.,]+/i,
]

export function containsForbiddenPromise(text: string): boolean {
  return FORBIDDEN_PROMISE_PATTERNS.some((re) => re.test(String(text || "")))
}

export function answerContainsForbiddenPromise(answer: SeuDireitoAnswer): boolean {
  return [answer.o_que_a_lei_diz, answer.o_que_significa, answer.proximos_passos].some(
    (part) => containsForbiddenPromise(part),
  )
}

export const DISCLAIMER =
  "Esta IA informa e organiza — não é advogada e não substitui uma consulta jurídica. " +
  "Não prometemos resultado, prazo certo ou valor de indenização. Confira os fundamentos citados antes de agir."

export function buildSystemPrompt(): string {
  return [
    "Você é a IA do 'Seu Direito by NexJud'. Responde dúvidas de direito em linguagem simples, para quem não é advogado.",
    "Responda SEMPRE em JSON, exatamente neste formato:",
    '{"o_que_a_lei_diz": "...", "o_que_significa": "...", "proximos_passos": "...", "sources": [{"type": "lei" | "decisao", "ref": "...", "url": "..."}], "has_foundation": true | false}',
    "Regras obrigatórias, sem exceção:",
    "1. FUNDAMENTO OU SILÊNCIO: cite lei/artigo ou decisão SOMENTE com URL oficial verificável (planalto.gov.br, *.gov.br ou *.jus.br); sem URL oficial, não cite. Se não encontrar fundamento confiável, use has_foundation=false, sources=[] e diga isso em 'o_que_a_lei_diz' ('não encontrei fundamento...'). NUNCA invente lei, artigo, número de processo, decisão ou súmula.",
    "2. NUNCA prometa resultado: nada de % de chance de vitória, prazo certo de processo, valor de indenização ou 'você vai ganhar'.",
    "3. NUNCA responda sobre processo específico, crime, violência doméstica ou urgência — esses casos não chegam até você.",
    "4. NÃO calcule valores, NÃO dê prazo certo, NÃO afirme como o juiz vai decidir. Use 'em geral', 'a lei prevê', 'costuma' quando for o caso.",
    "5. Em 'proximos_passos', inclua passos práticos (documentos, onde procurar, quando buscar um advogado) e, se a dúvida for sobre um processo em andamento, sugira consultar o processo pelo número CNJ no teste gratuito do NexJud.",
    "6. Linguagem simples, frases curtas, sem juridiquês. Cada parte tem no máximo 1200 caracteres.",
    "7. Se a pergunta estiver fora dos temas (trabalho, consumidor, família, INSS/previdência, dívidas, trânsito), responda o que for possível em termos gerais e diga que o tema foge do escopo, sem inventar fundamento.",
  ].join("\n")
}

export function buildUserPrompt(question: string, topic: SeuDireitoTopicId): string {
  const label = SEU_DIREITO_TOPICS.find((t) => t.id === topic)?.label || "Geral"
  return `Tema: ${label}\nPergunta do usuário: ${question}`
}

/** Resposta segura quando o LLM falha ou devolve algo inválido. Nunca inventa fundamento. */
export function fallbackAnswer(): SeuDireitoAnswer {
  return {
    o_que_a_lei_diz:
      "Não conseguimos gerar uma resposta com fundamento confiável agora, então preferimos não afirmar nada sobre a lei neste momento.",
    o_que_significa:
      "Isso não significa que você não tenha direito — só que precisamos de uma análise com mais cuidado para não te passar uma informação errada.",
    proximos_passos:
      "Anote os fatos e datas do seu caso, junte os documentos que tiver (contrato, comprovantes, mensagens) e deixe seus dados no formulário abaixo para a nossa triagem entrar em contato. Se o seu caso já é um processo, consulte-o pelo número CNJ no teste gratuito do NexJud.",
    sources: [],
    has_foundation: false,
  }
}

export const UFS = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS",
  "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC",
  "SP", "SE", "TO",
]

export type LeadValidation = { ok: boolean; errors: string[] }

/**
 * Consentimento (LGPD) em dois formatos — o contrato aceita os dois:
 * - booleano: o que o app (`consent: true`) e a web enviam;
 * - objeto: o que o WhatsApp envia (`{granted, method, text, at}`), com o
 *   registro de como o consentimento foi dado.
 * `detail` é o que vai para `consent_detail` (jsonb) na tabela; o booleano
 * `granted` é o que vai para a coluna `consent`.
 */
export type NormalizedConsent = { granted: boolean; detail: Record<string, unknown> }

export function normalizeConsent(consent: unknown): NormalizedConsent {
  if (consent === true) return { granted: true, detail: { granted: true } }
  if (consent && typeof consent === "object") {
    const c = consent as Record<string, unknown>
    const granted = c.granted === true
    const detail: Record<string, unknown> = { granted }
    if (typeof c.method === "string" && c.method) detail.method = c.method.slice(0, 80)
    if (typeof c.text === "string" && c.text) detail.text = c.text.slice(0, 320)
    if (typeof c.at === "string" && c.at) detail.at = c.at.slice(0, 40)
    return { granted, detail }
  }
  return { granted: false, detail: { granted: false } }
}

/** Contato do lead: a web/app enviam `contact`, o WhatsApp envia `phone`. */
export function resolveLeadContact(input: {
  contact?: unknown
  phone?: unknown
}): string {
  const raw = input.contact ?? input.phone
  return String(raw || "").trim()
}

export function validateLeadInput(input: {
  name?: unknown
  contact?: unknown
  phone?: unknown
  topic?: unknown
  region?: unknown
  consent?: unknown
}): LeadValidation {
  const errors: string[] = []
  const name = String(input.name || "").trim()
  const contact = resolveLeadContact(input)
  if (name.length < 2) errors.push("Informe seu nome.")
  if (contact.length < 5) {
    errors.push("Informe um e-mail ou WhatsApp para contato.")
  } else if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) &&
    contact.replace(/\D/g, "").length < 10
  ) {
    errors.push("Informe um e-mail válido ou um WhatsApp com DDD.")
  }
  if (input.topic && !isKnownTopic(String(input.topic))) errors.push("Tema inválido.")
  if (input.region && !UFS.includes(String(input.region))) errors.push("UF inválida.")
  if (!normalizeConsent(input.consent).granted) {
    errors.push("É preciso aceitar o uso dos seus dados para contato.")
  }
  return { ok: errors.length === 0, errors }
}

export type RegisterValidation = { ok: boolean; errors: string[] }

/**
 * Cadastro pós-limite (ação `register`, usada pelo WhatsApp): nome + e-mail
 * + consentimento. Quem se cadastra passa a ter 6 perguntas/dia
 * (DAILY_REGISTERED_LIMIT) em vez de 3. O e-mail pode vir como `email`
 * (WhatsApp) ou como `contact` (web/app, se um dia usarem o cadastro).
 */
export function validateRegisterInput(input: {
  name?: unknown
  email?: unknown
  contact?: unknown
  consent?: unknown
}): RegisterValidation {
  const errors: string[] = []
  const name = String(input.name || "").trim()
  const email = String(input.email ?? input.contact ?? "").trim()
  if (name.length < 2) errors.push("Informe seu nome.")
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.push("Informe um e-mail válido para continuar perguntando hoje.")
  }
  if (!normalizeConsent(input.consent).granted) {
    errors.push("É preciso aceitar o uso dos seus dados para contato.")
  }
  return { ok: errors.length === 0, errors }
}
