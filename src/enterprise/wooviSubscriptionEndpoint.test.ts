import { describe, expect, it } from "vitest";
import { WOOVI_SUBSCRIPTIONS_URL } from "../../supabase/functions/_shared/wooviSubscriptionEndpoint";

describe("WOOVI_SUBSCRIPTIONS_URL", () => {
  it("uses the documented Woovi subscriptions endpoint", () => {
    expect(WOOVI_SUBSCRIPTIONS_URL).toBe(
      "https://api.woovi.com/api/v1/subscriptions",
    );
  });

  it("does not regress to the legacy singular route without /api", () => {
    expect(WOOVI_SUBSCRIPTIONS_URL).not.toBe(
      "https://api.woovi.com/v1/subscription",
    );
    expect(WOOVI_SUBSCRIPTIONS_URL).not.toContain("/v1/subscription'");
  });
});
