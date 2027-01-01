import { describe, expect, it } from "vitest"
import {
  formatLawyerReview,
  hasLawyerReview,
  isLawyerReviewLogEnabled,
  validateLawyerReview,
} from "./lawyerReview"

describe("lawyerReview (N3, gated)", () => {
  it("desligado por padrão; só liga com 'true' exato", () => {
    expect(isLawyerReviewLogEnabled(undefined)).toBe(false)
    expect(isLawyerReviewLogEnabled("false")).toBe(false)
    expect(isLawyerReviewLogEnabled("1")).toBe(false)
    expect(isLawyerReviewLogEnabled("true")).toBe(true)
  })

  it("valida nome obrigatório e normaliza OAB/nota", () => {
    expect(() => validateLawyerReview({ name: "  " })).toThrow()
    expect(validateLawyerReview({ name: "  Ana Souza ", oab: " sp123456 ", note: " ok " })).toEqual({
      name: "Ana Souza",
      oab: "SP123456",
      note: "ok",
    })
    expect(validateLawyerReview({ name: "Ana Souza" })).toEqual({
      name: "Ana Souza",
      oab: null,
      note: null,
    })
  })

  it("só considera revisado com nome e data; formata quem/quando", () => {
    expect(hasLawyerReview(null)).toBe(false)
    expect(hasLawyerReview({ reviewed_by_name: "Ana" })).toBe(false)
    const draft = {
      reviewed_by_name: "Ana Souza",
      reviewed_by_oab: "SP123456",
      reviewed_at: "2027-01-01T15:00:00.000Z",
    }
    expect(hasLawyerReview(draft)).toBe(true)
    expect(formatLawyerReview(draft)).toContain("Revisado por Ana Souza (OAB SP123456) em ")
    expect(formatLawyerReview({})).toBeNull()
  })
})
