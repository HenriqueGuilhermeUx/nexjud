import { describe, expect, it, vi, afterEach } from "vitest"
import {
  getStoredAttribution,
  hasUtm,
  initMetaPixel,
  parseUtmParams,
  trackCnjTestCompleted,
  trackPixCheckoutGenerated,
  trackPixPaidConfirmed,
  trackSeuDireitoFunnel,
  UTM_STORAGE_KEY,
} from "./marketingAttribution"

afterEach(() => {
  delete (globalThis as { fbq?: unknown }).fbq
  delete (globalThis as { gtag?: unknown }).gtag
  vi.restoreAllMocks()
})

describe("parseUtmParams", () => {
  it("extrai só as UTMs conhecidas", () => {
    const parsed = parseUtmParams("?utm_source=meta&utm_medium=cpc&utm_campaign=nexjud_teste_cnj&utm_content=consumidor&foo=bar")
    expect(parsed).toEqual({
      utm_source: "meta",
      utm_medium: "cpc",
      utm_campaign: "nexjud_teste_cnj",
      utm_content: "consumidor",
    })
    expect(hasUtm(parsed)).toBe(true)
  })

  it("sem UTM, retorna vazio", () => {
    expect(parseUtmParams("")).toEqual({})
    expect(hasUtm({})).toBe(false)
  })
})

describe("trackCnjTestCompleted", () => {
  it("dispara CnjTestCompleted no pixel com as UTMs guardadas, sem CNJ", () => {
    const fbq = vi.fn()
    ;(globalThis as { fbq?: unknown }).fbq = fbq
    const storage = new Map([[UTM_STORAGE_KEY, JSON.stringify({ utm_source: "meta", utm_content: "trabalhista" })]])
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    })
    trackCnjTestCompleted({ court_alias: "trt2" })
    expect(fbq).toHaveBeenCalledWith("trackCustom", "CnjTestCompleted", {
      court_alias: "trt2",
      utm_source: "meta",
      utm_content: "trabalhista",
    })
    expect(JSON.stringify(fbq.mock.calls)).not.toMatch(/\d{7}-\d{2}/)
    vi.unstubAllGlobals()
  })

  it("sem pixel, é no-op e não lança", () => {
    expect(() => trackCnjTestCompleted()).not.toThrow()
  })
})

describe("initMetaPixel / getStoredAttribution", () => {
  it("sem ID configurado, não carrega nada", () => {
    expect(initMetaPixel(undefined)).toBe(false)
    expect(initMetaPixel("")).toBe(false)
    expect(initMetaPixel("não-numérico")).toBe(false)
  })

  it("atribuição inválida no storage retorna vazio", () => {
    expect(getStoredAttribution({ getItem: () => "quebrado{" })).toEqual({})
    expect(getStoredAttribution({ getItem: () => null })).toEqual({})
  })
})

describe("funil pago Pix", () => {
  it("InitiateCheckout leva só plano/valor/UTM, sem dado pessoal", () => {
    const fbq = vi.fn()
    ;(globalThis as { fbq?: unknown }).fbq = fbq
    vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ utm_source: "meta" }), setItem: () => {} })
    trackPixCheckoutGenerated("pro", 129)
    expect(fbq).toHaveBeenCalledWith("track", "InitiateCheckout", {
      content_name: "pro", value: 129, currency: "BRL", utm_source: "meta",
    })
    vi.unstubAllGlobals()
  })

  it("Purchase dispara uma vez por pedido e não vaza o id do pedido", () => {
    const fbq = vi.fn()
    ;(globalThis as { fbq?: unknown }).fbq = fbq
    const store = new Map<string, string>()
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    })
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} })
    expect(trackPixPaidConfirmed("pro", 129, "order-123")).toBe(true)
    expect(trackPixPaidConfirmed("pro", 129, "order-123")).toBe(false)
    expect(fbq).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(fbq.mock.calls)).not.toContain("order-123")
    vi.unstubAllGlobals()
  })

  it("sem pixel, funil pago é no-op e não lança", () => {
    expect(() => trackPixCheckoutGenerated("pro", 129)).not.toThrow()
    expect(() => trackPixPaidConfirmed("pro", 129)).not.toThrow()
  })
})

describe("funil do cidadão (Seu Direito)", () => {
  it("dispara passo + categoria sem dado pessoal e Lead no lead consentido", () => {
    const fbq = vi.fn()
    ;(globalThis as { fbq?: unknown }).fbq = fbq
    vi.stubGlobal("localStorage", {
      getItem: (k: string) =>
        k === UTM_STORAGE_KEY ? JSON.stringify({ utm_source: "meta" }) : null,
      setItem: () => {},
    })
    trackSeuDireitoFunnel("question_asked", "consumo")
    trackSeuDireitoFunnel("lead_submitted", "consumo")
    expect(fbq).toHaveBeenCalledWith("trackCustom", "SeuDireitoQuestionAsked", {
      content_name: "seu_direito",
      funnel_step: "question_asked",
      content_category: "consumo",
      utm_source: "meta",
    })
    expect(fbq).toHaveBeenCalledWith(
      "track",
      "Lead",
      expect.objectContaining({ funnel_step: "lead_submitted" }),
    )
    vi.unstubAllGlobals()
  })

  it("categoria fora do padrão é descartada e sem pixel é no-op", () => {
    const fbq = vi.fn()
    ;(globalThis as { fbq?: unknown }).fbq = fbq
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} })
    trackSeuDireitoFunnel("document_downloaded", "Maria Silva maria@exemplo.com")
    expect(JSON.stringify(fbq.mock.calls)).not.toContain("Maria")
    expect(JSON.stringify(fbq.mock.calls)).not.toContain("exemplo.com")
    vi.unstubAllGlobals()
    delete (globalThis as { fbq?: unknown }).fbq
    expect(() => trackSeuDireitoFunnel("answer_received")).not.toThrow()
  })
})
