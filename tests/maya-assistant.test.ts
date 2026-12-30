import { describe, expect, it } from "vitest"
import { buildMayaContext, compactHistory } from "../netlify/functions/maya-assistant.mjs"

const NOW = new Date("2026-12-10T12:00:00.000Z")

function intimation(overrides = {}) {
  return {
    process_number: "0000000-00.2026.8.26.0000",
    court: "TJSP",
    document_type: "Intimação",
    deadline: { label: "Contrarrazões", days: 15, unit: "uteis" },
    due_date: "2026-12-15T00:00:00.000Z",
    status: "open",
    // Estes campos existem na tabela mas NUNCA podem ir para o contexto da Maya.
    text_excerpt: "SEGREDO: teor da intimação que não pode vazar",
    ...overrides,
  }
}

describe("buildMayaContext", () => {
  it("conta processos, intimações e movimentações não lidas", () => {
    const context = buildMayaContext({
      cases: [{ id: "c1" }, { id: "c2" }],
      intimations: [intimation(), intimation({ due_date: "2026-12-20T00:00:00.000Z" })],
      movements: [{ title: "Saiu decisão" }],
      now: NOW,
    })
    expect(context.counts).toEqual({
      activeCases: 2,
      openIntimations: 2,
      dueThisWeek: 1,
      unreadMovements: 1,
    })
  })

  it("conta como desta semana só o prazo até 7 dias", () => {
    const context = buildMayaContext({
      intimations: [
        intimation({ due_date: "2026-12-17T00:00:00.000Z" }),
        intimation({ due_date: "2026-12-18T00:00:00.000Z" }),
        intimation({ due_date: null }),
      ],
      now: NOW,
    })
    expect(context.counts.dueThisWeek).toBe(1)
  })

  it("leva só metadados operacionais do prazo — nunca o texto da intimação", () => {
    const context = buildMayaContext({ intimations: [intimation()], now: NOW })
    expect(context.nextDeadlines).toHaveLength(1)
    expect(context.nextDeadlines[0]).toEqual({
      dueDate: "2026-12-15T00:00:00.000Z",
      label: "Contrarrazões",
      processNumber: "0000000-00.2026.8.26.0000",
      court: "TJSP",
    })
    expect(JSON.stringify(context)).not.toContain("SEGREDO")
    expect(JSON.stringify(context)).not.toContain("text_excerpt")
  })

  it("usa o tipo do documento quando o prazo contado não tem rótulo", () => {
    const context = buildMayaContext({
      intimations: [intimation({ deadline: null, document_type: "Despacho" })],
      now: NOW,
    })
    expect(context.nextDeadlines[0].label).toBe("Despacho")
  })

  it("limita a 10 prazos e 10 movimentações", () => {
    const context = buildMayaContext({
      intimations: Array.from({ length: 15 }, (_, i) => intimation({ due_date: `2026-12-${String(10 + i).padStart(2, "0")}T00:00:00.000Z` })),
      movements: Array.from({ length: 12 }, (_, i) => ({ title: `Movimentação ${i}` })),
      now: NOW,
    })
    expect(context.nextDeadlines).toHaveLength(10)
    expect(context.recentMovements).toHaveLength(10)
  })

  it("leva só o título da movimentação — nunca o corpo da mensagem", () => {
    const context = buildMayaContext({
      movements: [{ title: "Saiu decisão", message: "CORPO SECRETO da notificação", process_number: "0000000-00.2026.8.26.0000" }],
      now: NOW,
    })
    expect(context.recentMovements[0]).toEqual({
      title: "Saiu decisão",
      processNumber: "0000000-00.2026.8.26.0000",
      createdAt: "",
    })
    expect(JSON.stringify(context)).not.toContain("CORPO SECRETO")
  })

  it("tolera contexto vazio", () => {
    expect(buildMayaContext({ now: NOW }).counts).toEqual({
      activeCases: 0,
      openIntimations: 0,
      dueThisWeek: 0,
      unreadMovements: 0,
    })
  })
})

describe("compactHistory", () => {
  it("mantém só as 12 últimas trocas de usuário e assistente", () => {
    const history = [
      { role: "system", content: "não entra" },
      ...Array.from({ length: 14 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `msg ${i}` })),
    ]
    const compacted = compactHistory(history)
    expect(compacted).toHaveLength(12)
    expect(compacted.every((m) => m.role === "user" || m.role === "assistant")).toBe(true)
    expect(compacted[0].content).toBe("msg 2")
  })

  it("corta conteúdo longo", () => {
    const compacted = compactHistory([{ role: "user", content: "x".repeat(9000) }])
    expect(compacted[0].content).toHaveLength(6000)
  })
})
