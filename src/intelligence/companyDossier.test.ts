import { describe, expect, it } from "vitest"
import { formatCnpjInput } from "@/lib/companyDossier"
import { buildDossier, classifyProcess, formatCnpj, kindPriority, validCnpj, type CompanyProcess } from "../../supabase/functions/_shared/companyAnalysis"

const base = (over: Partial<CompanyProcess>): CompanyProcess => ({
  number: "0000001-00.2025.8.26.0100",
  startedAt: new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10),
  court: "TJSP",
  className: "Procedimento Comum Cível",
  subjects: [],
  value: null,
  active: true,
  polo: "passivo",
  url: null,
  ...over,
})

describe("dossiê de CNPJ", () => {
  it("valida e formata CNPJ", () => {
    expect(validCnpj("11222333000181")).toBe(true)
    expect(validCnpj("11222333000180")).toBe(false)
    expect(validCnpj("00000000000000")).toBe(false)
    expect(formatCnpj("11222333000181")).toBe("11.222.333/0001-81")
    expect(formatCnpjInput("11222333000181")).toBe("11.222.333/0001-81")
    expect(formatCnpjInput("1122233")).toBe("11.222.33")
  })

  it("classifica pelo tipo de processo e pela Justiça do Trabalho", () => {
    expect(classifyProcess(base({ className: "Execução Fiscal" }))).toBe("execucao_fiscal")
    expect(classifyProcess(base({ className: "Recuperação Judicial" }))).toBe("recuperacao_judicial")
    expect(classifyProcess(base({ className: "Falência de Empresários" }))).toBe("falencia")
    expect(classifyProcess(base({ className: "Execução de Título Extrajudicial" }))).toBe("cobranca")
    expect(classifyProcess(base({ className: "Ação Trabalhista - Rito Ordinário", number: "0001000-10.2025.5.02.0001" }))).toBe("trabalhista")
    expect(classifyProcess(base({}))).toBe("outro")
    expect(kindPriority("recuperacao_judicial", "ativo")).toBe("critical")
    expect(kindPriority("execucao_fiscal", "passivo")).toBe("high")
  })

  it("soma o que a empresa deve e marca risco crítico com recuperação judicial", () => {
    const items = [
      base({ className: "Recuperação Judicial", polo: "ativo" }),
      base({ className: "Execução Fiscal", value: 10000 }),
      base({ className: "Execução Fiscal", value: 5000, active: false }),
      base({ className: "Cumprimento de sentença", value: 2000 }),
      base({ polo: "ativo" }),
      base({ polo: null }),
    ]
    const d = buildDossier("11222333000181", "teste", { ok: true, company: { name: "ACME LTDA", total: 6 }, items, truncated: false, credits: 0 }, null)
    expect(d.asDefendant.count).toBe(3)
    expect(d.asDefendant.value).toBe(12000)
    expect(d.fiscal).toEqual({ count: 2, active: 1, value: 10000 })
    expect(d.collections.active).toBe(1)
    expect(d.asPlaintiff.count).toBe(2)
    expect(d.insolvency).toHaveLength(1)
    expect(d.risk.level).toBe("critico")
    expect(d.growth.last12).toBe(3)
  })

  it("sem processos como ré, risco baixo", () => {
    const d = buildDossier("11222333000181", "teste", { ok: true, company: { name: null, total: 0 }, items: [], truncated: false, credits: 0 }, { name: "ACME", tradeName: null, status: "ATIVA", openedAt: null, capital: null, size: null, city: null, uf: null, activity: null })
    expect(d.risk.level).toBe("baixo")
    expect(d.company.name).toBe("ACME")
  })
})
