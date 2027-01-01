// Instrumentação mínima de marketing (Meta Ads / UTM).
//
// Segurança por padrão: sem VITE_META_PIXEL_ID configurado, nada é carregado
// e nenhum evento sai do navegador — só as UTMs ficam guardadas localmente.
// Nunca enviamos o número CNJ nem dados do processo para ferramentas de mídia.

export const UTM_STORAGE_KEY = "nexjud_utm_attribution"

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const

export type UtmAttribution = Partial<Record<(typeof UTM_KEYS)[number], string>> & {
  captured_at?: string
}

type Fbq = (...args: unknown[]) => void
type Gtag = (...args: unknown[]) => void

function fbq(): Fbq | undefined {
  const candidate = (globalThis as { fbq?: unknown }).fbq
  return typeof candidate === "function" ? (candidate as Fbq) : undefined
}

function gtag(): Gtag | undefined {
  const candidate = (globalThis as { gtag?: unknown }).gtag
  return typeof candidate === "function" ? (candidate as Gtag) : undefined
}

export function parseUtmParams(search: string): UtmAttribution {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search)
  const attribution: UtmAttribution = {}
  for (const key of UTM_KEYS) {
    const value = params.get(key)?.trim()
    if (value) attribution[key] = value.slice(0, 200)
  }
  return attribution
}

export function hasUtm(attribution: UtmAttribution): boolean {
  return UTM_KEYS.some((key) => Boolean(attribution[key]))
}

export function getStoredAttribution(storage?: Pick<Storage, "getItem">): UtmAttribution {
  try {
    const raw = (storage ?? globalThis.localStorage)?.getItem(UTM_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as UtmAttribution
    return parsed && typeof parsed === "object" ? parsed : {}
  } catch {
    return {}
  }
}

/** Guarda as UTMs da URL atual (se houver) e inicializa o pixel, se configurado. */
export function captureMarketingAttribution(): UtmAttribution {
  let attribution: UtmAttribution = {}
  try {
    attribution = parseUtmParams(globalThis.location?.search ?? "")
    if (hasUtm(attribution)) {
      attribution.captured_at = new Date().toISOString()
      globalThis.localStorage?.setItem(UTM_STORAGE_KEY, JSON.stringify(attribution))
    } else {
      attribution = getStoredAttribution()
    }
  } catch {
    // armazenamento indisponível: segue sem atribuição
  }
  initMetaPixel()
  return attribution
}

let pixelInitialized = false

/** Carrega o Meta Pixel somente quando VITE_META_PIXEL_ID está configurado. */
export function initMetaPixel(pixelId: string | undefined = import.meta.env.VITE_META_PIXEL_ID): boolean {
  const id = pixelId?.trim()
  if (!id || !/^\d+$/.test(id) || pixelInitialized || typeof document === "undefined") return false
  pixelInitialized = true
  const w = globalThis as { fbq?: Fbq & { queue?: unknown[]; loaded?: boolean; version?: string } }
  if (!w.fbq) {
    const queue: unknown[] = []
    const stub = ((...args: unknown[]) => { queue.push(args) }) as Fbq & { queue: unknown[]; loaded: boolean; version: string }
    stub.queue = queue
    stub.loaded = true
    stub.version = "2.0"
    w.fbq = stub
    const script = document.createElement("script")
    script.async = true
    script.src = "https://connect.facebook.net/en_US/fbevents.js"
    document.head.appendChild(script)
  }
  w.fbq("init", id)
  w.fbq("track", "PageView")
  return true
}

/**
 * Evento de conversão do teste de CNJ concluído (processo encontrado).
 * Só dispara para pixel/gtag já presentes; sem eles, é um no-op silencioso.
 */
export function trackCnjTestCompleted(extra: Record<string, string | number | boolean> = {}): void {
  const attribution = getStoredAttribution()
  const payload: Record<string, string | number | boolean> = { ...extra }
  for (const key of UTM_KEYS) {
    if (attribution[key]) payload[key] = attribution[key] as string
  }
  try {
    fbq()?.("trackCustom", "CnjTestCompleted", payload)
  } catch { /* mídia nunca pode quebrar o teste */ }
  try {
    gtag()?.("event", "cnj_test_completed", payload)
  } catch { /* idem */ }
}

/**
 * Funil pago (01/01/2027): fecha a medição teste CNJ -> Pix gerado -> Pix pago.
 * Sem pixel/gtag é no-op silencioso. Nunca enviamos CPF/CNPJ, e-mail, número
 * de processo nem id do pedido para ferramentas de mídia — só plano e valor.
 */
function funnelPayload(plan: string, valueBrl: number): Record<string, string | number> {
  const attribution = getStoredAttribution()
  const payload: Record<string, string | number> = {
    content_name: plan,
    value: valueBrl,
    currency: "BRL",
  }
  for (const key of UTM_KEYS) {
    if (attribution[key]) payload[key] = attribution[key] as string
  }
  return payload
}

/** Pix gerado no checkout (intenção de compra, ainda não é receita). */
export function trackPixCheckoutGenerated(plan: string, valueBrl: number): void {
  const payload = funnelPayload(plan, valueBrl)
  try {
    fbq()?.("track", "InitiateCheckout", payload)
  } catch { /* mídia nunca pode quebrar o checkout */ }
  try {
    gtag()?.("event", "begin_checkout", payload)
  } catch { /* idem */ }
}

const PURCHASE_DEDUPE_KEY = "nexjud_purchase_tracked_orders"

/**
 * Pix confirmado pelo servidor (status "paid" lido da NexJud, nunca clique
 * do usuário). Dedupe local por pedido: o id fica só no navegador, não sai
 * no payload. Retorna true só quando o evento foi disparado nesta chamada.
 */
export function trackPixPaidConfirmed(plan: string, valueBrl: number, orderId?: string): boolean {
  if (orderId) {
    try {
      const raw = globalThis.sessionStorage?.getItem(PURCHASE_DEDUPE_KEY)
      const seen: string[] = raw ? (JSON.parse(raw) as string[]) : []
      if (seen.includes(orderId)) return false
      seen.push(orderId)
      globalThis.sessionStorage?.setItem(PURCHASE_DEDUPE_KEY, JSON.stringify(seen.slice(-20)))
    } catch { /* sem storage, dispara uma vez por montagem da tela */ }
  }
  const payload = funnelPayload(plan, valueBrl)
  try {
    fbq()?.("track", "Purchase", payload)
  } catch { /* mídia nunca pode quebrar a confirmação */ }
  try {
    gtag()?.("event", "purchase", payload)
  } catch { /* idem */ }
  return true
}
