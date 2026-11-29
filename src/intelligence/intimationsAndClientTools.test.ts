import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { computeDeadline, countDeadline, detectArea, findTextDeadlines, isCountingDay } from "../../supabase/functions/_shared/deadlines"
import { styleInstructions } from "../../supabase/functions/_shared/officeStyle"
import { daysUntil, googleCalendarUrl, icsContent, whatsappUrl } from "@/lib/calendarLinks"
import { joinPages, looksScanned } from "@/lib/fileText"
import { analysisToDraftContext } from "./caseFileContext"

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8")

describe("prazos contados a partir do DJEN", () => {
  it("conta dias úteis a partir do 1º dia útil após a publicação", () => {
    // Disponibilizada sexta 27/11/2026 → publicação seg 30/11 → início ter 01/12.
    expect(countDeadline("2026-11-27", 5, "uteis")).toEqual({ publicationDate: "2026-11-30", startDate: "2026-12-01", dueDate: "2026-12-07" })
  })

  it("pula feriado nacional (20/11, Consciência Negra) e fim de semana", () => {
    // Disponibilizada qui 19/11 → 20/11 feriado → publicação seg 23/11 → início 24/11.
    expect(countDeadline("2026-11-19", 10, "uteis").dueDate).toBe("2026-12-07")
  })

  it("suspende de 20/12 a 20/1 (CPC art. 220)", () => {
    expect(countDeadline("2026-11-27", 15, "uteis").dueDate).toBe("2027-01-21")
    expect(countDeadline("2026-12-15", 5, "uteis").dueDate).toBe("2027-01-25")
    expect(isCountingDay(new Date(Date.UTC(2027, 0, 20)))).toBe(false)
    expect(isCountingDay(new Date(Date.UTC(2027, 0, 21)))).toBe(true)
  })

  it("não pula Carnaval nem feriado local (a data nunca fica depois do prazo real)", () => {
    // Carnaval 2027: 08 e 09/02 contam como dias úteis na nossa conta.
    expect(isCountingDay(new Date(Date.UTC(2027, 1, 8)))).toBe(true)
    expect(isCountingDay(new Date(Date.UTC(2027, 1, 9)))).toBe(true)
  })

  it("lê o prazo escrito na publicação, em número ou por extenso", () => {
    expect(findTextDeadlines("Intime-se para, no prazo de 15 (quinze) dias, manifestar-se.")).toEqual([{ days: 15, unit: "uteis" }])
    expect(findTextDeadlines("Manifeste-se em cinco dias.")).toEqual([{ days: 5, unit: "uteis" }])
    expect(findTextDeadlines("prazo de vinte e cinco dias corridos")).toEqual([{ days: 25, unit: "corridos" }])
    expect(findTextDeadlines("cumpra em 48 horas")).toEqual([{ days: 2, unit: "corridos", hours: 48 }])
    expect(findTextDeadlines("audiência designada para 10 de março")).toEqual([])
  })

  it("prefere o prazo escrito e, havendo vários, o mais curto", () => {
    const info = computeDeadline({ availableDate: "2026-11-27", text: "No prazo de 15 dias, a autora. Após, em 5 dias, o réu.", kind: "despacho", court: "TJSP" })
    expect(info?.basis).toBe("texto")
    expect(info?.days).toBe(5)
    expect(info?.alternatives.map(a => a.days)).toContain(15)
  })

  it("sentença cível sem prazo escrito: embargos e apelação prováveis", () => {
    const info = computeDeadline({ availableDate: "2026-11-27", text: "JULGO PROCEDENTE o pedido.", kind: "sentenca", court: "TJSP", judgingBody: "3ª Vara Cível" })
    expect(info?.basis).toBe("provavel")
    expect(info?.label).toMatch(/Embargos de declaração/)
    expect(info?.alternatives[0]).toMatchObject({ days: 15, dueDate: "2027-01-21" })
    expect(info?.caveats.join(" ")).toMatch(/Confirme no sistema do tribunal/)
  })

  it("trabalho, juizado e penal têm prazos próprios", () => {
    expect(detectArea({ court: "TRT2", text: "" })).toBe("trabalho")
    expect(detectArea({ court: "TJSP", judgingBody: "Juizado Especial Cível", text: "" })).toBe("juizado")
    expect(detectArea({ court: "TJSP", judgingBody: "2ª Vara Criminal", text: "" })).toBe("penal")
    const trab = computeDeadline({ availableDate: "2026-11-27", text: "Julgo procedente.", kind: "sentenca", court: "TRT2" })
    expect(trab?.alternatives.some(a => /Recurso ordinário/.test(a.label) && a.days === 8)).toBe(true)
    const penal = computeDeadline({ availableDate: "2026-11-27", text: "Julgo procedente a denúncia.", kind: "sentenca", court: "TJSP", judgingBody: "2ª Vara Criminal" })
    expect(penal?.unit).toBe("corridos")
    expect(penal?.dueDate).toBe("2026-12-02")
  })

  it("avisa sobre prazo em dobro quando há Fazenda Pública no texto", () => {
    const info = computeDeadline({ availableDate: "2026-11-27", text: "Intime-se o Município de Campinas para, no prazo de 15 dias, contestar.", kind: "despacho", court: "TJSP" })
    expect(info?.caveats.join(" ")).toMatch(/em dobro/)
  })

  it("intimação para a parte agir sem prazo escrito: prazo geral de 5 dias (CPC art. 218, § 3º)", () => {
    const info = computeDeadline({ availableDate: "2026-11-27", text: "Ato ordinatório: manifeste-se a parte autora sobre a contestação.", kind: "outro", court: "TJSP" })
    expect(info?.days).toBe(5)
    expect(info?.label).toMatch(/218/)
    const written = computeDeadline({ availableDate: "2026-11-27", text: "Manifeste-se a autora no prazo de 15 dias.", kind: "outro", court: "TJSP" })
    expect(written?.days).toBe(15)
    expect(written?.alternatives.some(a => /Prazo geral/.test(a.label))).toBe(false)
  })

  it("sem data ou sem prazo identificável não inventa prazo", () => {
    expect(computeDeadline({ availableDate: null, text: "no prazo de 5 dias", kind: "despacho" })).toBeNull()
    expect(computeDeadline({ availableDate: "2026-11-27", text: "Vistos. Aguarde-se.", kind: "despacho" })).toBeNull()
  })
})

describe("agenda, WhatsApp e leitura de arquivos", () => {
  it("monta o evento de dia inteiro no Google Agenda e no .ics", () => {
    const url = new URL(googleCalendarUrl({ title: "Prazo: Apelação", date: "2027-01-21", details: "Confirme no tribunal" }))
    expect(url.searchParams.get("dates")).toBe("20270121/20270122")
    const ics = icsContent({ title: "Prazo, teste; ok", date: "2027-01-21" }, "abc", new Date("2026-11-28T12:00:00Z"))
    expect(ics).toContain("DTSTART;VALUE=DATE:20270121")
    expect(ics).toContain("SUMMARY:Prazo\\, teste\\; ok")
    expect(ics).toContain("TRIGGER:-P1D")
  })

  it("conta dias até o vencimento e abre o WhatsApp com o texto", () => {
    expect(daysUntil("2026-11-30", new Date(2026, 10, 28, 15))).toBe(2)
    expect(whatsappUrl("Olá, João")).toBe("https://wa.me/?text=Ol%C3%A1%2C%20Jo%C3%A3o")
  })

  it("marca as páginas e reconhece PDF escaneado", () => {
    expect(joinPages(["Petição inicial", "Contestação"])).toBe("--- Página 1 ---\nPetição inicial\n\n--- Página 2 ---\nContestação")
    expect(looksScanned(["", " ", "texto curto"])).toBe(true)
    expect(looksScanned(["x".repeat(500), "y".repeat(500)])).toBe(false)
  })

  it("leva a leitura dos autos para a peça, com as fragilidades do outro lado", () => {
    const ctx = analysisToDraftContext({
      resumo: "Ação de cobrança.",
      pedidos: [{ pedido: "Pagamento de R$ 10 mil", pagina: 3 }],
      pontosFracos: { autor: [{ ponto: "Sem contrato assinado", pagina: 4 }], reu: [{ ponto: "Confessou a dívida por e-mail", pagina: 40 }] },
    }, "autor")
    expect(ctx.caseText).toContain("Pagamento de R$ 10 mil")
    expect(ctx.focus).toContain("Explorar as fragilidades da outra parte: Confessou a dívida por e-mail")
    expect(ctx.focus).toContain("Defender nossos pontos fracos: Sem contrato assinado")
  })

  it("transforma o estilo do escritório em instruções para o gerador", () => {
    const text = styleInstructions({ tom: "técnico e direto", estrutura: ["DOS FATOS", "DO DIREITO", "DOS PEDIDOS"], vazio: "" })
    expect(text).toContain("- Tom: técnico e direto")
    expect(text).toContain("DOS FATOS; DO DIREITO; DOS PEDIDOS")
  })
})

describe("segurança das funções novas", () => {
  it("toda função nova exige login e não guarda o texto dos autos nem das peças", () => {
    for (const fn of ["oab-intimations", "client-update", "case-file-analysis", "office-style"]) {
      const src = read(`../../supabase/functions/${fn}/index.ts`)
      expect(src, fn).toContain("requireUser(req")
    }
    const autos = read("../../supabase/functions/case-file-analysis/index.ts")
    expect(autos).not.toMatch(/insert\(\{[^}]*\btext:/)
    const style = read("../../supabase/functions/office-style/index.ts")
    expect(style).not.toMatch(/samples:\s*samples/)
  })

  it("a mensagem ao cliente nunca é enviada automaticamente", () => {
    const fn = read("../../supabase/functions/client-update/index.ts")
    expect(fn).not.toMatch(/resend|api\.resend|wa\.me|twilio/i)
    const dialog = read("../components/ClientMessageDialog.tsx")
    expect(dialog).toContain("Nada é enviado sem você")
  })

  it("web, PWA e app mostram intimações e a mensagem ao cliente", () => {
    expect(read("../pages/MyProcesses.tsx")).toContain("IntimationsPanel")
    expect(read("../pages/CompanionPWA.tsx")).toContain("IntimationsPWA")
    const mobile = read("../../mobile/App.tsx")
    expect(mobile).toContain("IntimationsCard")
    expect(mobile).toContain('functions.invoke("client-update"')
  })
})
