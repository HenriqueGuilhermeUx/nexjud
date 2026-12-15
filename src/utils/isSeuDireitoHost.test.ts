import { describe, expect, it } from "vitest"
import { SEU_DIREITO_HOST, isSeuDireitoHost } from "./isSeuDireitoHost"

describe("isSeuDireitoHost", () => {
  it("reconhece o subdomínio do Seu Direito", () => {
    expect(SEU_DIREITO_HOST).toBe("seudireito.nexjudsolucoes.com.br")
    expect(isSeuDireitoHost("seudireito.nexjudsolucoes.com.br")).toBe(true)
    expect(isSeuDireitoHost("SEUDIREITO.NEXJUDSOLUCOES.COM.BR")).toBe(true)
  })

  it("não confunde com a página principal nem com outro host", () => {
    expect(isSeuDireitoHost("nexjudsolucoes.com.br")).toBe(false)
    expect(isSeuDireitoHost("www.nexjudsolucoes.com.br")).toBe(false)
    expect(isSeuDireitoHost("seudireito.outro-dominio.com.br")).toBe(false)
    expect(isSeuDireitoHost("seudireito-nexjudsolucoes.com.br")).toBe(false)
    expect(isSeuDireitoHost("localhost")).toBe(false)
    expect(isSeuDireitoHost("")).toBe(false)
  })
})
