import { describe, expect, it, vi, beforeEach } from "vitest"

const invokeMock = vi.fn()

// Ambiente node do vitest não tem localStorage: stub em memória.
const store = new Map<string, string>()
Object.defineProperty(globalThis, "localStorage", {
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v) },
    removeItem: (k: string) => { store.delete(k) },
    clear: () => { store.clear() },
  },
  configurable: true,
})

vi.mock("@/lib/supabase", () => ({
  getSupabase: () => ({ functions: { invoke: invokeMock } }),
}))

import {
  SEU_DIREITO_ANON_KEY,
  askSeuDireito,
  getAnonymousId,
  getSeuDireitoStatus,
  submitSeuDireitoLead,
} from "./seuDireitoService"

function jsonResponse(payload: unknown) {
  return {
    json: async () => payload,
  }
}

describe("getAnonymousId", () => {
  beforeEach(() => {
    localStorage.clear()
    invokeMock.mockReset()
  })

  it("gera um id estável por navegador", () => {
    const first = getAnonymousId()
    const second = getAnonymousId()
    expect(first).toBe(second)
    expect(localStorage.getItem(SEU_DIREITO_ANON_KEY)).toBe(first)
    expect(first.length).toBeGreaterThanOrEqual(8)
  })
})

describe("askSeuDireito", () => {
  beforeEach(() => {
    localStorage.clear()
    invokeMock.mockReset()
  })

  it("devolve a resposta em 3 partes com fontes e o restante do dia", async () => {
    invokeMock.mockResolvedValue({
      data: {
        question_id: "q-1",
        answer: {
          o_que_a_lei_diz: "A CLT prevê...",
          o_que_significa: "No seu caso...",
          proximos_passos: "Confira...",
        },
        sources: [{ type: "lei", ref: "CLT, art. 487" }],
        has_foundation: true,
        topic: "trabalho",
        remaining_today: 2,
      },
      error: null,
    })
    const result = await askSeuDireito("fui demitido sem justa causa, o que recebo?", "trabalho")
    expect(result.error).toBeNull()
    expect(result.data?.answer?.o_que_a_lei_diz).toContain("CLT")
    expect(result.data?.sources).toHaveLength(1)
    expect(result.data?.remaining_today).toBe(2)
    expect(invokeMock).toHaveBeenCalledWith(
      "seu-direito",
      expect.objectContaining({ body: expect.objectContaining({ channel: "web" }) }),
    )
  })

  it("sinaliza limite atingido (429) com a mensagem do servidor", async () => {
    invokeMock.mockResolvedValue({
      data: null,
      error: { context: jsonResponse({ error: "Você usou suas 3 perguntas grátis de hoje.", limit: true }) },
    })
    const result = await askSeuDireito("fui demitido, o que recebo?")
    expect(result.limitReached).toBe(true)
    expect(result.error).toContain("3 perguntas grátis")
  })

  it("devolve erro amigável quando a função falha sem corpo", async () => {
    invokeMock.mockResolvedValue({ data: null, error: {} })
    const result = await askSeuDireito("fui demitido, o que recebo?")
    expect(result.limitReached).toBe(false)
    expect(result.error).toContain("Não foi possível responder agora")
  })
})

describe("getSeuDireitoStatus", () => {
  beforeEach(() => {
    localStorage.clear()
    invokeMock.mockReset()
  })

  it("devolve limite e restante sem consumir pergunta", async () => {
    invokeMock.mockResolvedValue({ data: { limit: 3, used: 1, remaining_today: 2 }, error: null })
    await expect(getSeuDireitoStatus()).resolves.toEqual({ limit: 3, used: 1, remaining_today: 2 })
    expect(invokeMock).toHaveBeenCalledWith(
      "seu-direito",
      expect.objectContaining({ body: expect.objectContaining({ action: "status" }) }),
    )
  })

  it("retorna null quando indisponível (a página segue sem contador)", async () => {
    invokeMock.mockResolvedValue({ data: null, error: {} })
    await expect(getSeuDireitoStatus()).resolves.toBeNull()
  })
})

describe("submitSeuDireitoLead", () => {
  beforeEach(() => {
    localStorage.clear()
    invokeMock.mockReset()
  })

  it("envia lead com consentimento e devolve o id", async () => {
    invokeMock.mockResolvedValue({ data: { ok: true, lead_id: "lead-1" }, error: null })
    const result = await submitSeuDireitoLead({
      name: "Maria",
      contact: "maria@email.com",
      topic: "trabalho",
      region: "SP",
      consent: true,
    })
    expect(result.error).toBeNull()
    expect(result.data?.lead_id).toBe("lead-1")
  })

  it("não envia sem consentimento nem sem nome (validação no cliente)", async () => {
    const noConsent = await submitSeuDireitoLead({ name: "Maria", contact: "maria@email.com", consent: false })
    expect(noConsent.error).toContain("aceitar o uso dos seus dados")
    expect(invokeMock).not.toHaveBeenCalled()

    const noName = await submitSeuDireitoLead({ name: " ", contact: "maria@email.com", consent: true })
    expect(noName.error).toContain("Informe seu nome")
    expect(invokeMock).not.toHaveBeenCalled()
  })

  it("devolve a mensagem do servidor quando o lead é recusado", async () => {
    invokeMock.mockResolvedValue({
      data: null,
      error: { context: jsonResponse({ error: "Informe um e-mail válido ou um WhatsApp com DDD." }) },
    })
    const result = await submitSeuDireitoLead({ name: "Maria", contact: "x", consent: true })
    expect(result.error).toContain("e-mail válido")
  })
})
