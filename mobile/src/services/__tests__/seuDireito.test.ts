/**
 * Testes unitários do client "Seu Direito by NexJud".
 * Roda com: npm test  (tsc -p tsconfig.test.json && node --test .test-build/...)
 * Não toca em rede nem no AsyncStorage real: transporte e storage são fakes.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import {
  FREE_DAILY_LIMIT,
  SeuDireitoLimitError,
  SeuDireitoError,
  askQuestion,
  getAnonymousId,
  getDailyUsage,
  getRemainingToday,
  isLimitSignal,
  parseAskResponse,
  reconcileRemainingToday,
  submitLead,
  type SeuDireitoDeps,
  type SeuDireitoInvoke,
  type SeuDireitoStorage,
} from "../seuDireito"

function memoryStorage(initial: Record<string, string> = {}): SeuDireitoStorage {
  const store = new Map(Object.entries(initial))
  return {
    getItem: async (key: string) => store.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      store.set(key, value)
    },
  }
}

function invokeWith(response: { data: unknown; error?: unknown }): SeuDireitoInvoke {
  return async () => ({ data: response.data, error: response.error ?? null })
}

function invokeCapture(captured: Array<Record<string, unknown>>, response: { data: unknown; error?: unknown }): SeuDireitoInvoke {
  return async (body) => {
    captured.push(body)
    return { data: response.data, error: response.error ?? null }
  }
}

const validAnswer = {
  answer: {
    o_que_a_lei_diz: "A CLT prevê aviso prévio de 30 dias.",
    o_que_significa: "No seu caso, isso significa que...",
    proximos_passos: "1. Junte o termo de rescisão. 2. Procure um advogado.",
  },
  sources: [
    { type: "lei", ref: "CLT, art. 487", url: "https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm" },
    { type: "decisao", ref: "TST, RR 123" },
  ],
  topic: "trabalho",
  sensitive: false,
  needs_human: false,
  remaining_today: 2,
}

test("parseAskResponse: resposta válida vira as 3 partes + fontes + remaining", () => {
  const result = parseAskResponse(validAnswer)
  assert.equal(result.answer?.o_que_a_lei_diz, "A CLT prevê aviso prévio de 30 dias.")
  assert.equal(result.answer?.o_que_significa, "No seu caso, isso significa que...")
  assert.equal(result.answer?.proximos_passos.startsWith("1. Junte"), true)
  assert.equal(result.sources.length, 2)
  assert.equal(result.sources[0].ref, "CLT, art. 487")
  assert.equal(result.topic, "trabalho")
  assert.equal(result.needsHuman, false)
  assert.equal(result.remainingToday, 2)
})

test("parseAskResponse: sensível/urgente não recebe resposta automática", () => {
  const result = parseAskResponse({
    ...validAnswer,
    answer: null,
    sources: [],
    sensitive: true,
    needs_human: true,
  })
  assert.equal(result.answer, null)
  assert.equal(result.needsHuman, true)
  assert.equal(result.sensitive, true)
})

test("parseAskResponse: needs_human sem sensitive também bloqueia a resposta", () => {
  const result = parseAskResponse({ ...validAnswer, answer: undefined, needs_human: true })
  assert.equal(result.answer, null)
  assert.equal(result.needsHuman, true)
})

test("parseAskResponse: resposta incompleta (sem uma das 3 partes) é rejeitada", () => {
  assert.throws(
    () =>
      parseAskResponse({
        ...validAnswer,
        answer: { o_que_a_lei_diz: "x", o_que_significa: "y" },
      }),
    SeuDireitoError,
  )
  assert.throws(() => parseAskResponse(null), SeuDireitoError)
  assert.throws(() => parseAskResponse({ topic: "trabalho" }), SeuDireitoError)
})

test("parseAskResponse: fontes malformadas são descartadas, nunca completadas", () => {
  const result = parseAskResponse({
    ...validAnswer,
    sources: [
      { type: "lei", ref: "CLT, art. 487" },
      { type: "blog", ref: "um post qualquer" },
      { type: "lei" },
      "texto solto",
    ],
  })
  assert.equal(result.sources.length, 1)
  assert.equal(result.sources[0].ref, "CLT, art. 487")
})

test("parseAskResponse: limite sinalizado no corpo vira SeuDireitoLimitError", () => {
  assert.throws(() => parseAskResponse({ error: { code: "limit_reached" } }), SeuDireitoLimitError)
  assert.throws(() => parseAskResponse({ code: "daily_limit" }), SeuDireitoLimitError)
})

test("isLimitSignal: detecta 429 por status, contexto e mensagem", () => {
  assert.equal(isLimitSignal({ status: 429 }, null), true)
  assert.equal(isLimitSignal({ context: { status: 429 } }, null), true)
  assert.equal(isLimitSignal({ message: "Edge Function returned a non-2xx status code (429)" }, null), true)
  assert.equal(isLimitSignal({ message: "Too Many Requests" }, null), true)
  assert.equal(isLimitSignal({ message: "limite diário atingido" }, null), true)
  assert.equal(isLimitSignal({ message: "boom" }, null), false)
  assert.equal(isLimitSignal(null, { error: { code: "limit_reached" } }), true)
})

test("askQuestion: envia o contrato exato (question, channel app, anonymous_id)", async () => {
  const captured: Array<Record<string, unknown>> = []
  const storage = memoryStorage()
  const deps: SeuDireitoDeps = { invoke: invokeCapture(captured, { data: validAnswer }), storage }
  const result = await askQuestion(deps, { question: "Fui demitido sem justa causa, o que recebo?", topic: "trabalho" })
  assert.equal(captured.length, 1)
  assert.equal(captured[0].question, "Fui demitido sem justa causa, o que recebo?")
  assert.equal(captured[0].topic, "trabalho")
  assert.equal(captured[0].channel, "app")
  assert.equal(typeof captured[0].anonymous_id, "string")
  assert.ok(String(captured[0].anonymous_id).startsWith("sd-"))
  assert.equal(result.remainingToday, 2)
  // contador local reconciliado com a API (3 - 2 = 1 usada)
  assert.equal((await getDailyUsage(deps)).used, 1)
})

test("askQuestion: sem topic, o campo não é enviado", async () => {
  const captured: Array<Record<string, unknown>> = []
  const deps: SeuDireitoDeps = {
    invoke: invokeCapture(captured, { data: { ...validAnswer, remaining_today: 1 } }),
    storage: memoryStorage(),
  }
  await askQuestion(deps, { question: "Tenho uma dúvida de direito." })
  assert.equal("topic" in captured[0], false)
})

test("askQuestion: erro 429 vira SeuDireitoLimitError (abre o cadastro)", async () => {
  const deps: SeuDireitoDeps = {
    invoke: invokeWith({ data: null, error: { status: 429, message: "Too Many Requests" } }),
    storage: memoryStorage(),
  }
  await assert.rejects(
    askQuestion(deps, { question: "Fui demitido, e agora?", topic: "trabalho" }),
    SeuDireitoLimitError,
  )
})

test("askQuestion: erro genérico vira SeuDireitoError (não vaza detalhe interno)", async () => {
  const deps: SeuDireitoDeps = {
    invoke: invokeWith({ data: null, error: { message: "fetch failed: socket hang up" } }),
    storage: memoryStorage(),
  }
  await assert.rejects(
    askQuestion(deps, { question: "Fui demitido, e agora?" }),
    (err: unknown) => err instanceof SeuDireitoError && !(err instanceof SeuDireitoLimitError),
  )
})

test("askQuestion: pergunta vazia ou tema inválido são rejeitados antes da rede", async () => {
  const calls: Array<Record<string, unknown>> = []
  const deps: SeuDireitoDeps = { invoke: invokeCapture(calls, { data: validAnswer }), storage: memoryStorage() }
  await assert.rejects(askQuestion(deps, { question: "  " }), SeuDireitoError)
  await assert.rejects(
    askQuestion(deps, { question: "Dúvida válida", topic: "criminal" as never }),
    SeuDireitoError,
  )
  assert.equal(calls.length, 0)
})

test("anonymous_id: persistido e estável entre chamadas", async () => {
  const storage = memoryStorage()
  const first = await getAnonymousId({ storage })
  const second = await getAnonymousId({ storage })
  assert.equal(first, second)
  assert.ok(first.startsWith("sd-"))
})

test("contador diário: 3 perguntas, zera no dia seguinte, respeita a API", async () => {
  const storage = memoryStorage()
  const deps: SeuDireitoDeps = { storage }
  const today = new Date("2026-12-10T10:00:00-03:00")
  const tomorrow = new Date("2026-12-11T10:00:00-03:00")
  assert.equal(await getRemainingToday(deps, today), FREE_DAILY_LIMIT)
  await reconcileRemainingToday(deps, 1, today)
  assert.equal(await getRemainingToday(deps, today), 1)
  assert.equal(await getRemainingToday(deps, tomorrow), FREE_DAILY_LIMIT)
  await reconcileRemainingToday(deps, 0, today)
  assert.equal(await getRemainingToday(deps, today), 0)
})

test("submitLead: envia action lead com região e question_id (fase 2 pronta)", async () => {
  const captured: Array<Record<string, unknown>> = []
  const deps: SeuDireitoDeps = {
    invoke: invokeCapture(captured, { data: { status: "novo", routing_mode: "internal" } }),
    storage: memoryStorage(),
  }
  const result = await submitLead(deps, {
    name: "Maria Silva",
    contact: "maria@email.com",
    topic: "trabalho",
    region: "SP",
    questionId: "q-123",
    consent: true,
  })
  assert.equal(captured[0].action, "lead")
  assert.equal(captured[0].name, "Maria Silva")
  assert.equal(captured[0].contact, "maria@email.com")
  assert.equal(captured[0].topic, "trabalho")
  assert.equal(captured[0].region, "SP")
  assert.equal(captured[0].question_id, "q-123")
  assert.equal(captured[0].consent, true)
  assert.equal(result.status, "novo")
  assert.equal(result.routingMode, "internal")
})

test("submitLead: região vazia e question_id ausente são omitidos", async () => {
  const captured: Array<Record<string, unknown>> = []
  const deps: SeuDireitoDeps = {
    invoke: invokeCapture(captured, { data: {} }),
    storage: memoryStorage(),
  }
  await submitLead(deps, { name: "João", contact: "11999999999", topic: "consumidor", consent: true })
  assert.equal("region" in captured[0], false)
  assert.equal("question_id" in captured[0], false)
})

test("submitLead: sem consentimento, sem nome ou sem contato não envia", async () => {
  const calls: Array<Record<string, unknown>> = []
  const deps: SeuDireitoDeps = { invoke: invokeCapture(calls, { data: {} }), storage: memoryStorage() }
  await assert.rejects(
    submitLead(deps, { name: "João", contact: "joao@email.com", topic: "trabalho", consent: false }),
    SeuDireitoError,
  )
  await assert.rejects(
    submitLead(deps, { name: " ", contact: "joao@email.com", topic: "trabalho", consent: true }),
    SeuDireitoError,
  )
  await assert.rejects(
    submitLead(deps, { name: "João", contact: " ", topic: "trabalho", consent: true }),
    SeuDireitoError,
  )
  assert.equal(calls.length, 0)
})
