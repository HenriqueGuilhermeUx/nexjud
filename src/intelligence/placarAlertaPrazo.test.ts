import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { buildThesisScoreboard, normalizeThesisOutcome } from "../../supabase/functions/_shared/thesisScoreboard"
import {
  buildDecisionAlertHtml,
  buildDecisionAlertSubject,
  decisionAlertFingerprint,
  decisionAlertKindLabel,
  isDecisionAlertKind,
} from "../../supabase/functions/_shared/decisionAlert"
import { computeDeadline } from "../../supabase/functions/_shared/deadlines"

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8")

const LINK = "https://esaj.tjsp.jus.br/x"

describe("1. Placar da vara por tese", () => {
  it("conta só decisões com link, por resultado, sem percentuais", () => {
    const board = buildThesisScoreboard([
      { outcome: "procedente", link: `${LINK}/1`, date: "2026-11-20", processNumber: "1000001-11.2025.8.26.0100" },
      { outcome: "procedente", link: `${LINK}/2`, date: "2026-11-18", processNumber: "1000002-22.2025.8.26.0100" },
      { outcome: "parcialmente_procedente", link: `${LINK}/3`, date: "2026-11-10", processNumber: "1000003-33.2025.8.26.0100" },
      { outcome: "improcedente", link: `${LINK}/4`, date: "2026-10-05", processNumber: "1000004-44.2025.8.26.0100" },
      { outcome: "procedente", link: null, date: "2026-10-01", processNumber: "1000005-55.2025.8.26.0100" },
    ])
    expect(board.total).toBe(4)
    expect(board.procedente).toBe(2)
    expect(board.parcialmente_procedente).toBe(1)
    expect(board.improcedente).toBe(1)
    expect(board.semLink).toBe(1)
    expect(board.hasBase).toBe(true)
    expect(board.decisions.every((d) => Boolean(d.link))).toBe(true)
    expect(board.decisions[0].outcomeLabel).toBe("Procedente")
    expect(board.note).toMatch(/Não é chance de êxito/)
    // Nenhum campo numérico de probabilidade/chance no placar — só contagens.
    expect(Object.keys(board)).not.toEqual(expect.arrayContaining(["probability", "chance", "percentual", "successRate"]))
    expect(JSON.stringify(board)).not.toMatch(/"probability"|"chance":|"percentual"|successRate/i)
  })

  it("não confunde improcedente com procedente e aceita rótulo em português", () => {
    expect(normalizeThesisOutcome("improcedente")).toBe("improcedente")
    expect(normalizeThesisOutcome("Improcedente")).toBe("improcedente")
    expect(normalizeThesisOutcome("Parcialmente procedente")).toBe("parcialmente_procedente")
    expect(normalizeThesisOutcome("Procedente")).toBe("procedente")
    expect(normalizeThesisOutcome("homologacao")).toBe("outros")
    expect(normalizeThesisOutcome(null)).toBeNull()
    expect(normalizeThesisOutcome("")).toBeNull()
  })

  it("sem refs com link, o placar fica sem base — nunca inventa número", () => {
    expect(buildThesisScoreboard([]).hasBase).toBe(false)
    expect(buildThesisScoreboard([]).total).toBe(0)
    expect(buildThesisScoreboard([{ outcome: "procedente", link: null }]).total).toBe(0)
    expect(buildThesisScoreboard(null).hasBase).toBe(false)
  })
})

describe("2. Alerta 'saiu decisão'", () => {
  it("só sentença, acórdão e decisão disparam o alerta imediato", () => {
    expect(isDecisionAlertKind("sentenca")).toBe(true)
    expect(isDecisionAlertKind("acordao")).toBe(true)
    expect(isDecisionAlertKind("decisao")).toBe(true)
    expect(isDecisionAlertKind("despacho")).toBe(false)
    expect(isDecisionAlertKind("outro")).toBe(false)
    expect(isDecisionAlertKind(undefined)).toBe(false)
    expect(decisionAlertKindLabel("sentenca")).toBe("Sentença")
  })

  it("assunto e e-mail não vazam HTML do texto da decisão", () => {
    expect(buildDecisionAlertSubject("Proc. 1000123", "Sentença")).toContain("Sentença")
    const html = buildDecisionAlertHtml({
      firstName: "Ana",
      caseTitle: "Proc. 1000123",
      cnj: "1000123-45.2024.8.26.0100",
      kindLabel: "Sentença",
      date: "2026-12-09",
      summary: "<script>alert(1)</script> Julgo procedente.",
      action: "Preparar a apelação.",
      deadline: "até 24/12/2026 (15 dias úteis)",
      tribunalLink: "https://esaj.tjsp.jus.br/x",
      appUrl: "https://nexjudsolucoes.com.br/dashboard",
    })
    expect(html).not.toContain("<script>alert(1)</script>")
    expect(html).toContain("&lt;script&gt;")
    expect(html).toContain("SAIU SENTENÇA")
    expect(html).toContain("Prazo:")
    expect(html).toContain("https://nexjudsolucoes.com.br/dashboard")
  })

  it("fingerprint do alerta é estável por caso e publicação", () => {
    expect(decisionAlertFingerprint("c1", "djen:abc")).toBe(decisionAlertFingerprint("c1", "djen:abc"))
    expect(decisionAlertFingerprint("c1", "djen:abc")).not.toBe(decisionAlertFingerprint("c1", "djen:xyz"))
  })

  it("case-monitor usa o alerta imediato para decisão e o resumo como fallback", () => {
    const monitor = read("../../supabase/functions/case-monitor/index.ts")
    expect(monitor).toContain("sendDecisionAlert")
    expect(monitor).toContain("isDecisionAlertKind")
    expect(monitor).toContain("decision_alert")
    expect(monitor).toContain("decisionAlerts")
    // E-mail imediato falhou? A notificação fica pendente e o resumo diário a inclui.
    expect(monitor).toContain('"decision_alert"')
    expect(read("../../supabase/functions/_shared/decisionAlert.ts")).toContain("decision-alert:")
    expect(read("../../supabase/functions/_shared/decisionAlert.ts")).toContain("api.resend.com/emails")
  })
})

describe("3. Prazo automático a partir da publicação", () => {
  it("extrai o prazo escrito na publicação; sem prazo, devolve null (prazo a confirmar)", () => {
    const info = computeDeadline({
      availableDate: "2026-12-09",
      text: "Intime-se a parte autora para manifestar-se em 15 dias.",
      kind: "despacho",
      court: "TJSP",
      judgingBody: "2ª Vara Cível",
      className: "Procedimento Comum Cível",
      documentType: "Despacho",
    })
    expect(info).not.toBeNull()
    expect(info?.basis).toBe("texto")
    expect(info?.days).toBe(15)
    expect(info?.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)

    const none = computeDeadline({
      availableDate: "2026-12-09",
      text: "Publique-se. Registre-se. Intime-se.",
      kind: "despacho",
      court: "TJSP",
      judgingBody: "2ª Vara Cível",
      className: "Procedimento Comum Cível",
      documentType: "Despacho",
    })
    expect(none).toBeNull()
  })

  it("decision-intelligence anexa o prazo às publicações do processo e a UI mostra 'prazo a confirmar' quando não há", () => {
    const fn = read("../../supabase/functions/decision-intelligence/index.ts")
    expect(fn).toContain("computeDeadline")
    expect(fn).toContain("buildThesisScoreboard")
    expect(fn).toContain("scoreboard")
    expect(fn).toContain("publicView(p, true)")
    expect(fn).toMatch(/Nunca dê percentuais/)
    expect(fn).not.toMatch(/successProbability|probability:/)
    for (const file of ["../components/JudgeDossierPanel.tsx", "../pages/CompanionPWA.tsx", "../../mobile/App.tsx"]) {
      const ui = read(file)
      expect(ui).toContain("Prazo a confirmar")
      expect(ui).toContain("Adicionar à agenda")
      expect(ui).toContain("Placar da vara")
    }
  })
})
