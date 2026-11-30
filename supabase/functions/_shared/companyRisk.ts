// Dossiê de CNPJ ("antes de processar, veja se a empresa paga"): fontes de dados.
// A fonte de processos fica atrás da interface LitigationProvider (companyAnalysis.ts): hoje
// Escavador; para trocar (ex.: Predictus), implemente a interface e devolva em litigationProvider().

import { escavadorDelete, escavadorGet, escavadorPost, type EscavadorResult } from "./escavador.ts"
import { formatCnj, onlyDigits } from "./cnj.ts"
import { formatCnpj, type CompanyProcess, type CompanyRegistry, type LitigationProvider, type Polo, type ProviderFetch } from "./companyAnalysis.ts"

export * from "./companyAnalysis.ts"

// deno-lint-ignore no-explicit-any
type Any = any

const normalize = (v: unknown) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()

// ---------------------------------------------------------------------------- Escavador

function escavadorProcess(item: Any, cnpj: string, companyName: string | null): CompanyProcess {
  const fontes: Any[] = Array.isArray(item?.fontes) ? item.fontes : []
  const tribunal = fontes.find((f) => f?.capa) || fontes[0] || {}
  const capa = tribunal?.capa || {}
  const root = cnpj.slice(0, 8)
  let polo: Polo = null
  for (const fonte of fontes) {
    for (const e of (Array.isArray(fonte?.envolvidos) ? fonte.envolvidos : [])) {
      const doc = onlyDigits(e?.cnpj || e?.documento || "")
      if (doc && (doc === cnpj || doc.slice(0, 8) === root)) {
        const p = String(e?.polo || "").toUpperCase()
        polo = p === "PASSIVO" ? "passivo" : p === "ATIVO" ? "ativo" : "outro"
        break
      }
    }
    if (polo) break
  }
  if (!polo && companyName) {
    // Sem CNPJ nos envolvidos: compara o nome com os títulos dos polos.
    const name = normalize(companyName).replace(/\b(ltda|s\.?a\.?|me|epp|eireli)\b/g, "").trim().slice(0, 25)
    if (name && normalize(item?.titulo_polo_passivo).includes(name)) polo = "passivo"
    else if (name && normalize(item?.titulo_polo_ativo).includes(name)) polo = "ativo"
  }
  const statuses = fontes.map((f) => String(f?.status_predito || "").toUpperCase()).filter(Boolean)
  const rawValue = capa?.valor_causa?.valor
  const value = rawValue === undefined || rawValue === null ? null : Number(rawValue)
  const subjects = [
    ...(Array.isArray(capa?.assuntos_normalizados) ? capa.assuntos_normalizados.map((a: Any) => a?.nome || a) : []),
    capa?.assunto,
  ].filter((s) => typeof s === "string" && s).slice(0, 6) as string[]
  return {
    number: formatCnj(onlyDigits(item?.numero_cnj || "")) || String(item?.numero_cnj || ""),
    startedAt: item?.data_inicio || capa?.data_distribuicao || null,
    court: tribunal?.sigla || tribunal?.nome || capa?.orgao_julgador || null,
    className: capa?.classe || null,
    subjects,
    value: Number.isFinite(value) && (value as number) > 0 && (value as number) < 1e12 ? value : null,
    active: statuses.length ? statuses.includes("ATIVO") : null,
    polo,
    url: tribunal?.url || null,
  }
}

export const escavadorProvider: LitigationProvider = {
  name: "escavador",
  async fetchCompanyProcesses(cnpj, maxPages) {
    let credits = 0
    let company: ProviderFetch["company"] = null
    const items: CompanyProcess[] = []
    let next: string | null = null
    let pages = 0
    do {
      const result: EscavadorResult<Any> = next
        ? await escavadorGet<Any>(next)
        : await escavadorGet<Any>("/envolvido/processos", { cpf_cnpj: cnpj, limit: 100, ordem: "desc" })
      credits += result.credits
      if (!result.ok) {
        if (result.status === 404 && !pages) return { ok: true, company: { name: null, total: 0 }, items: [], truncated: false, credits }
        if (!pages) return { ok: false, error: result.error, status: result.status, company: null, items: [], truncated: false, credits }
        break
      }
      const data: Any = result.data
      if (!company) {
        const found = data?.envolvido_encontrado || {}
        company = { name: found?.nome || null, total: Number(found?.quantidade_processos || 0) || 0 }
      }
      for (const item of (Array.isArray(data?.items) ? data.items : [])) items.push(escavadorProcess(item, cnpj, company?.name || null))
      next = typeof data?.links?.next === "string" && data.links.next ? data.links.next : null
      pages++
    } while (next && pages < maxPages)
    return { ok: true, company, items, truncated: Boolean(next), credits }
  },
  async getProcess(processNumber, cnpj) {
    const result = await escavadorGet<Any>(`/processos/numero_cnj/${formatCnj(onlyDigits(processNumber))}`)
    if (!result.ok) return { process: null, credits: result.credits }
    return { process: escavadorProcess(result.data, cnpj, null), credits: result.credits }
  },
  async createNewProcessMonitor(cnpj) {
    const result = await escavadorPost<Any>("/monitoramentos/novos-processos", { termo: formatCnpj(cnpj), variacoes: [cnpj] })
    if (!result.ok) return { ok: false, error: result.error, credits: result.credits }
    const id = result.data?.id ?? result.data?.monitoramento?.id
    return id ? { ok: true, externalId: String(id), credits: result.credits } : { ok: false, error: "no_id", credits: result.credits }
  },
  async deleteMonitor(externalId) {
    const result = await escavadorDelete(`/monitoramentos/novos-processos/${encodeURIComponent(externalId)}`)
    return result.ok
  },
}

/** Provedor ativo. Para trocar (ex.: Predictus), implemente LitigationProvider e devolva aqui. */
export function litigationProvider(): LitigationProvider {
  return escavadorProvider
}

// ---------------------------------------------------------------------------- Cadastro (Receita, via BrasilAPI, gratuito)

export async function fetchRegistry(cnpj: string): Promise<CompanyRegistry | null> {
  try {
    const response = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, { signal: AbortSignal.timeout(10_000) })
    if (!response.ok) return null
    const d: Any = await response.json()
    return {
      name: d?.razao_social || null,
      tradeName: d?.nome_fantasia || null,
      status: d?.descricao_situacao_cadastral || null,
      openedAt: d?.data_inicio_atividade || null,
      capital: Number.isFinite(Number(d?.capital_social)) ? Number(d.capital_social) : null,
      size: d?.porte || d?.descricao_porte || null,
      city: d?.municipio || null,
      uf: d?.uf || null,
      activity: d?.cnae_fiscal_descricao || null,
    }
  } catch {
    return null
  }
}

