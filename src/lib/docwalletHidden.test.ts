import { describe, expect, it } from "vitest";
import { DOCWALLET_PLAN_LIMITS } from "./docwalletHidden";

describe("limites DocWallet escondido NexJud", () => {
  it("custo ICP maximo <= 5% do preco de cada plano (Lacuna R$ 0,50)", () => {
    const prices = { pro: 197, intelligence: 397, enterprise: 797, plus: 1497 } as const;
    for (const [plan, price] of Object.entries(prices)) {
      const icp = DOCWALLET_PLAN_LIMITS[plan as keyof typeof prices].icpSignatures;
      expect(icp * 0.5 / price).toBeLessThanOrEqual(0.05);
    }
  });
  it("planos maiores tem franquia maior", () => {
    expect(DOCWALLET_PLAN_LIMITS.plus.documents)
      .toBeGreaterThan(DOCWALLET_PLAN_LIMITS.pro.documents);
  });
});
