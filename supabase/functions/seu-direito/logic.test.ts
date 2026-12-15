import { describe, expect, it } from "vitest"
import {
  DAILY_FREE_LIMIT,
  DAILY_REGISTERED_LIMIT,
  DEFAULT_GLOBAL_DAILY_CAP,
  MAX_QUESTIONS_PER_IP_PER_DAY,
  isOfficialSourceUrl,
  sanitizeAnswerSources,
  answerContainsForbiddenPromise,
  buildSystemPrompt,
  classifyTopic,
  containsForbiddenPromise,
  detectCnjInQuestion,
  detectSensitivity,
  fallbackAnswer,
  isLimitReached,
  normalizeAnonymousId,
  normalizeConsent,
  remainingToday,
  resolveLeadContact,
  saoPauloDayStartIso,
  validateAnswer,
  validateLeadInput,
  validateRegisterInput,
} from "./logic"

describe("classifyTopic", () => {
  it("classifica cada um dos 6 temas", () => {
    expect(classifyTopic("fui demitido sem justa causa, o que recebo de FGTS?")).toBe("trabalho")
    expect(classifyTopic("comprei um celular com defeito e a loja não quer trocar")).toBe("consumidor")
    expect(classifyTopic("quanto é a pensão do meu filho e como fica a guarda?")).toBe("familia")
    expect(classifyTopic("quando posso me aposentar pelo INSS?")).toBe("inss")
    expect(classifyTopic("meu nome está sujo no Serasa, como negociar a dívida?")).toBe("dividas")
    expect(classifyTopic("recebi uma multa de trânsito e quero recorrer, minha CNH está em risco")).toBe("transito")
  })

  it("respeita o tema sugerido quando válido e cai em outro sem sinal", () => {
    expect(classifyTopic("qualquer coisa", "inss")).toBe("inss")
    expect(classifyTopic("qualquer coisa", "tema-invalido")).toBe("outro")
    expect(classifyTopic("blá blá blá sem tema algum")).toBe("outro")
  })
})

describe("detectSensitivity", () => {
  it("criminal vai para humano, sem resposta automática", () => {
    const r = detectSensitivity("meu vizinho me ameaçou e registrei boletim de ocorrência, o que faço?")
    expect(r.sensitive).toBe(true)
    expect(r.reason).toBe("criminal")
  })

  it("violência doméstica tem prioridade sobre criminal", () => {
    const r = detectSensitivity("sofro violência doméstica, meu marido me bateu ontem")
    expect(r.sensitive).toBe(true)
    expect(r.reason).toBe("violencia_domestica")
  })

  it("urgência com risco imediato vai para humano", () => {
    const r = detectSensitivity("o oficial de justiça está na porta e vou ser despejado hoje, urgente")
    expect(r.sensitive).toBe(true)
    expect(r.reason).toBe("urgencia")
  })

  it("dúvida comum não é sensível", () => {
    expect(detectSensitivity("fui demitido sem justa causa, o que recebo?").sensitive).toBe(false)
    expect(detectSensitivity("comprei um produto com defeito, posso trocar?").sensitive).toBe(false)
    expect(detectSensitivity("quando me aposento pelo INSS?").sensitive).toBe(false)
  })
})

describe("detectCnjInQuestion", () => {
  it("encontra CNJ formatado e corrido", () => {
    expect(detectCnjInQuestion("meu processo 0001234-56.2024.8.26.0100 está parado")).toBe(
      "0001234-56.2024.8.26.0100",
    )
    expect(detectCnjInQuestion("processo 00012345620248260100")).toBe("00012345620248260100")
  })

  it("não confunde pergunta comum com CNJ", () => {
    expect(detectCnjInQuestion("fui demitido, o que recebo?")).toBeNull()
  })
})

describe("limite diário", () => {
  it("limite é 3 por dia", () => {
    expect(DAILY_FREE_LIMIT).toBe(3)
    expect(remainingToday(0)).toBe(3)
    expect(remainingToday(1)).toBe(2)
    expect(remainingToday(2)).toBe(1)
    expect(remainingToday(3)).toBe(0)
    expect(remainingToday(9)).toBe(0)
    expect(isLimitReached(2)).toBe(false)
    expect(isLimitReached(3)).toBe(true)
    expect(isLimitReached(4)).toBe(true)
  })

  it("início do dia usa o dia brasileiro (UTC-3)", () => {
    // 2026-12-10 02:00 UTC ainda é 09/12 23:00 em São Paulo.
    const iso = saoPauloDayStartIso(new Date("2026-12-10T02:00:00Z"))
    expect(iso).toBe("2026-12-09T00:00:00-03:00")
    expect(saoPauloDayStartIso(new Date("2026-12-10T15:00:00Z"))).toBe("2026-12-10T00:00:00-03:00")
  })
})

describe("normalizeAnonymousId", () => {
  it("aceita uuid e token opaco, recusa lixo", () => {
    expect(normalizeAnonymousId("550e8400-e29b-41d4-a716-446655440000")).toBe(
      "550e8400-e29b-41d4-a716-446655440000",
    )
    expect(normalizeAnonymousId("abc123_XYZ-9")).toBe("abc123_XYZ-9")
    expect(normalizeAnonymousId("curto")).toBeNull()
    expect(normalizeAnonymousId("tem espaço e ponto.")).toBeNull()
    expect(normalizeAnonymousId("")).toBeNull()
    expect(normalizeAnonymousId(undefined)).toBeNull()
  })
})

describe("validateAnswer", () => {
  const valid = {
    o_que_a_lei_diz: "A CLT prevê aviso prévio de 30 dias, conforme o art. 487 da CLT.",
    o_que_significa: "No seu caso, isso significa que a empresa precisa te avisar com antecedência.",
    proximos_passos: "Confira sua rescisão, guarde os comprovantes e procure um advogado se houver diferença.",
    sources: [{ type: "lei", ref: "CLT, art. 487" }],
    has_foundation: true,
  }

  it("aceita resposta completa com fundamento real", () => {
    expect(validateAnswer(valid).ok).toBe(true)
  })

  it("aceita resposta sem fundamento (silêncio) com sources vazio", () => {
    const noFoundation = { ...valid, sources: [], has_foundation: false }
    expect(validateAnswer(noFoundation).ok).toBe(true)
  })

  it("recusa parte faltando e fundamento incoerente", () => {
    expect(validateAnswer({ ...valid, o_que_a_lei_diz: "" }).ok).toBe(false)
    expect(validateAnswer({ ...valid, sources: [] }).ok).toBe(false) // diz que tem fundamento, mas não lista
    expect(validateAnswer({ ...valid, has_foundation: false }).ok).toBe(false) // diz que não tem, mas lista
    expect(validateAnswer({ ...valid, sources: [{ type: "livro", ref: "x" }] }).ok).toBe(false)
    expect(validateAnswer({ ...valid, sources: "CLT art. 487" }).ok).toBe(false)
    expect(validateAnswer(null).ok).toBe(false)
  })

  it("fallback nunca tem fundamento inventado", () => {
    const fb = fallbackAnswer()
    expect(validateAnswer(fb).ok).toBe(true)
    expect(fb.has_foundation).toBe(false)
    expect(fb.sources).toEqual([])
  })
})

describe("containsForbiddenPromise", () => {
  it("barra promessa de resultado, prazo certo e valor", () => {
    expect(containsForbiddenPromise("Você tem 85% de chance de ganhar.")).toBe(true)
    expect(containsForbiddenPromise("você vai ganhar com certeza")).toBe(true)
    expect(containsForbiddenPromise("o prazo certo de 30 dias")).toBe(true)
    expect(containsForbiddenPromise("indenização de R$ 10.000 garantida")).toBe(true)
    expect(answerContainsForbiddenPromise({
      o_que_a_lei_diz: "A lei prevê...",
      o_que_significa: "Você tem 90% de probabilidade de vitória.",
      proximos_passos: "Procure um advogado.",
      sources: [],
      has_foundation: false,
    })).toBe(true)
  })

  it("não barra linguagem cautelosa legítima", () => {
    expect(containsForbiddenPromise("A lei prevê aviso prévio. O prazo para conferir é de 2 anos.")).toBe(false)
    expect(containsForbiddenPromise("Em geral, o juiz avalia as provas do caso.")).toBe(false)
    expect(buildSystemPrompt()).toContain("NUNCA invente lei")
  })
})

describe("validateLeadInput", () => {
  it("aceita lead completo e recusa sem consentimento ou contato inválido", () => {
    expect(validateLeadInput({ name: "Maria", contact: "maria@email.com", topic: "trabalho", region: "SP", consent: true }).ok).toBe(true)
    expect(validateLeadInput({ name: "Maria", contact: "maria@email.com", consent: true }).ok).toBe(true)
    expect(validateLeadInput({ name: "Maria", contact: "11999999999", consent: true }).ok).toBe(true)
    expect(validateLeadInput({ name: "M", contact: "maria@email.com", consent: true }).ok).toBe(false)
    expect(validateLeadInput({ name: "Maria", contact: "não é contato", consent: true }).ok).toBe(false)
    expect(validateLeadInput({ name: "Maria", contact: "maria@email.com", consent: false }).ok).toBe(false)
    expect(validateLeadInput({ name: "Maria", contact: "maria@email.com", region: "XX", consent: true }).ok).toBe(false)
    expect(validateLeadInput({ name: "Maria", contact: "maria@email.com", topic: "tema-falso", consent: true }).ok).toBe(false)
  })

  it("aceita consentimento em objeto (WhatsApp) e contato em phone", () => {
    // WhatsApp envia consent:{granted, method, text, at} e phone, não contact.
    const whatsappConsent = { granted: true, method: "whatsapp_reply_sim", text: "SIM", at: "2026-12-10T20:00:00.000Z" }
    expect(validateLeadInput({ name: "Maria", phone: "5511999999999", consent: whatsappConsent }).ok).toBe(true)
    expect(validateLeadInput({ name: "Maria", contact: "maria@email.com", consent: whatsappConsent }).ok).toBe(true)
    expect(validateLeadInput({ name: "Maria", phone: "5511999999999", consent: { granted: false, method: "whatsapp_reply_sim", text: "NÃO", at: "2026-12-10T20:00:00.000Z" } }).ok).toBe(false)
    expect(validateLeadInput({ name: "Maria", phone: "5511999999999", consent: { method: "whatsapp_reply_sim" } }).ok).toBe(false)
    expect(validateLeadInput({ name: "Maria", consent: true }).ok).toBe(false) // sem contact nem phone
    expect(resolveLeadContact({ phone: "5511999999999" })).toBe("5511999999999")
    expect(resolveLeadContact({ contact: "maria@email.com", phone: "5511999999999" })).toBe("maria@email.com")
  })
})

describe("normalizeConsent", () => {
  it("aceita booleano e objeto com granted, recusa o resto", () => {
    expect(normalizeConsent(true).granted).toBe(true)
    expect(normalizeConsent(true).detail).toEqual({ granted: true })
    const obj = normalizeConsent({ granted: true, method: "whatsapp_reply_sim", text: "SIM", at: "2026-12-10T20:00:00.000Z" })
    expect(obj.granted).toBe(true)
    expect(obj.detail).toEqual({ granted: true, method: "whatsapp_reply_sim", text: "SIM", at: "2026-12-10T20:00:00.000Z" })
    expect(normalizeConsent({ granted: false }).granted).toBe(false)
    expect(normalizeConsent(false).granted).toBe(false)
    expect(normalizeConsent(null).granted).toBe(false)
    expect(normalizeConsent("SIM").granted).toBe(false)
  })
})

describe("validateRegisterInput", () => {
  it("cadastro pós-limite exige nome, e-mail válido e consentimento", () => {
    const consent = { granted: true, method: "whatsapp_reply_cadastro", text: "Maria Silva, maria@email.com", at: "2026-12-10T20:00:00.000Z" }
    expect(validateRegisterInput({ name: "Maria Silva", email: "maria@email.com", consent }).ok).toBe(true)
    expect(validateRegisterInput({ name: "Maria Silva", email: "maria@email.com", consent: true }).ok).toBe(true)
    expect(validateRegisterInput({ name: "Maria Silva", contact: "maria@email.com", consent: true }).ok).toBe(true)
    expect(validateRegisterInput({ name: "M", email: "maria@email.com", consent }).ok).toBe(false)
    expect(validateRegisterInput({ name: "Maria Silva", email: "não é e-mail", consent }).ok).toBe(false)
    expect(validateRegisterInput({ name: "Maria Silva", email: "maria@email.com", consent: false }).ok).toBe(false)
    expect(validateRegisterInput({ name: "Maria Silva", email: "maria@email.com" }).ok).toBe(false)
  })
})

describe("limite de cadastrado", () => {
  it("quem se cadastra tem 6/dia; sem cadastro, 3/dia", () => {
    expect(DAILY_REGISTERED_LIMIT).toBe(6)
    expect(remainingToday(3, DAILY_REGISTERED_LIMIT)).toBe(3)
    expect(remainingToday(5, DAILY_REGISTERED_LIMIT)).toBe(1)
    expect(remainingToday(6, DAILY_REGISTERED_LIMIT)).toBe(0)
    expect(isLimitReached(3, DAILY_REGISTERED_LIMIT)).toBe(false)
    expect(isLimitReached(6, DAILY_REGISTERED_LIMIT)).toBe(true)
    expect(remainingToday(3)).toBe(0) // sem cadastro o limite continua 3
  })
})

describe("fontes verificadas (auditoria 13/12)", () => {
  const base = {
    o_que_a_lei_diz: "texto suficientemente longo para validar",
    o_que_significa: "texto suficientemente longo para validar",
    proximos_passos: "texto suficientemente longo para validar",
    has_foundation: true,
  }
  it("só mantém fonte oficial .gov.br/.jus.br; sem ela, vira sem fundamento", () => {
    expect(isOfficialSourceUrl("https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm")).toBe(true)
    expect(isOfficialSourceUrl("https://esaj.tjsp.jus.br/consulta")).toBe(true)
    expect(isOfficialSourceUrl("https://exemplo.com/lei")).toBe(false)
    expect(isOfficialSourceUrl("http://www.planalto.gov.br/x")).toBe(false)
    const mista = sanitizeAnswerSources({ ...base, sources: [
      { type: "lei", ref: "CDC art. 35", url: "https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm" },
      { type: "decisao", ref: "decisão inventada", url: "https://exemplo.com/x" },
    ] })
    expect(mista.sources).toHaveLength(1)
    expect(mista.has_foundation).toBe(true)
    const semFonte = sanitizeAnswerSources({ ...base, sources: [
      { type: "lei", ref: "lei sem fonte", url: "https://exemplo.com/x" },
    ] })
    expect(semFonte.sources).toEqual([])
    expect(semFonte.has_foundation).toBe(false)
  })
})

describe("anti-abuso (auditoria 13/12)", () => {
  it("tetos por IP e global existem e são maiores que o limite individual", () => {
    expect(MAX_QUESTIONS_PER_IP_PER_DAY).toBeGreaterThan(DAILY_REGISTERED_LIMIT)
    expect(DEFAULT_GLOBAL_DAILY_CAP).toBeGreaterThan(MAX_QUESTIONS_PER_IP_PER_DAY)
  })
})
