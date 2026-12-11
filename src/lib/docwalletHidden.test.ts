import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { DOCWALLET_PLAN_LIMITS } from "./docwalletHidden";
// Nucleo server-side (Netlify Function), contrato real docwallet-backend #41.
// @ts-expect-error modulo .mjs sem tipos
import * as core from "../../netlify/lib/docwalletHidden.mjs";

const env = {
  DOCWALLET_HIDDEN_ENABLED: "true",
  DOCWALLET_BASE_URL: "https://dw.example",
  DOCWALLET_API_KEY: "dwsk_abc123.segredo",
};
const input = {
  externalRef: "hon-1", workspaceRef: "user-1", planCode: "pro", title: "Contrato de honorarios",
  contentText: "texto", parties: [{ name: "Cliente", email: "C@example.com" }],
  signatureMode: "electronic",
};
const jsonRes = (body: unknown, status = 201) => new Response(JSON.stringify(body),
  { status, headers: { "content-type": "application/json" } });

describe("limites DocWallet escondido NexJud", () => {
  it("custo ICP maximo <= 5% do preco de cada plano (Lacuna R$ 0,50)", () => {
    const prices = { pro: 197, intelligence: 397, enterprise: 797, plus: 1497 } as const;
    for (const [plan, price] of Object.entries(prices)) {
      const icp = DOCWALLET_PLAN_LIMITS[plan as keyof typeof prices].icpSignatures;
      expect(icp * 0.5 / price).toBeLessThanOrEqual(0.05);
    }
  });
  it("espelho UI = nucleo server", () => {
    expect(core.DOCWALLET_PLAN_LIMITS).toEqual(DOCWALLET_PLAN_LIMITS);
  });
  it("plano real: enterprise_plus -> plus; trial/cancelado sem franquia", () => {
    expect(core.resolveDocWalletPlan({ plan: "enterprise_plus", status: "active" })).toBe("plus");
    expect(core.resolveDocWalletPlan({ plan: "pro", status: "active" })).toBe("pro");
    expect(core.resolveDocWalletPlan({ plan: "trial", status: "trialing" })).toBeNull();
    expect(core.resolveDocWalletPlan({ plan: "pro", status: "canceled" })).toBeNull();
    expect(core.resolveDocWalletPlan(null)).toBeNull();
  });
});

describe("contrato real #41 (mock)", () => {
  it("desligado: zero rede", async () => {
    const fetchFn = vi.fn();
    await expect(core.createDocWalletSignature(input, { env: {}, fetchFn }))
      .rejects.toMatchObject({ code: "disabled" });
    expect(fetchFn).not.toHaveBeenCalled();
  });
  it("assinatura: POST /signatures, content, sem header produto/workspace", async () => {
    const fetchFn = vi.fn(async () => jsonRes({ success: true, signature: {
      id: "s1", title: input.title, status: "pending", mode: "electronic",
      source: { kind: "text_fallback" },
      parties: [{ id: "p1", name: "Cliente", email: "c@example.com", url: "/sign/cod" }],
    } }));
    const out = await core.createDocWalletSignature(input, { env, fetchFn });
    expect(out.parties[0].signUrl).toBe("https://dw.example/sign/cod");
    const [url, init]: any[] = fetchFn.mock.calls[0] as any;
    expect(url).toBe("https://dw.example/api/service/v1/signatures");
    expect(init.headers["x-docwallet-product"]).toBeUndefined();
    expect(init.headers["idempotency-key"]).toBe("nexjud:user-1:sig:hon-1");
    const sent = JSON.parse(init.body);
    expect(sent.content).toBe("texto");
    expect(sent.workspace_ref).toBe("nexjud:user-1");
    expect(sent.workspace_limits).toEqual(
      { documents: 300, electronic_signatures: 30, icp_signatures: 10 });
    expect(sent.plan_code).toBeUndefined();
  });
  it("PDF ICP: pdf_base64; 402 service_quota mapeado", async () => {
    const fetchFn = vi.fn(async () => jsonRes(
      { success: false, error: "q", code: "service_quota", scope: "workspace",
        metric: "icp_signatures", limit: 10, used: 10,
        workspace_ref: "nexjud:user-1", period: "2026-12" }, 402));
    await expect(core.createDocWalletSignature(
      { ...input, contentText: undefined, pdfBase64: "JVBERi0=", filename: "h.pdf", signatureMode: "icp" },
      { env, fetchFn })).rejects.toMatchObject({ code: "quota_exceeded",
        quota: { scope: "workspace", metric: "icp_signatures" } });
    expect(JSON.parse((fetchFn.mock.calls[0] as any)[1].body).pdf_base64).toBe("JVBERi0=");
  });
  it("webhook HMAC + parse so signature.completed", () => {
    const secret = "b".repeat(64);
    const body = JSON.stringify({ eventId: "signature.completed:s1", type: "signature.completed",
      product: "nexjud", signature: { id: "s1", status: "completed" } });
    const t = 1_800_000_000;
    const sig = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
    expect(core.verifyDocWalletWebhook(body, `t=${t},v1=${sig}`, secret, t)).toBe(true);
    expect(core.verifyDocWalletWebhook(body, `t=${t},v1=${sig}`, secret, t + 3600)).toBe(false);
    expect(core.parseDocWalletWebhook(body).signature.id).toBe("s1");
    expect(core.parseDocWalletWebhook(JSON.stringify({ type: "signature.declined" }))).toBeNull();
  });
  it("ICP sem PDF recusado; usage por workspace; dedupe replay", async () => {
    const fetchFn = vi.fn();
    await expect(core.createDocWalletSignature(
      { ...input, signatureMode: "icp" }, { env, fetchFn }))
      .rejects.toMatchObject({ code: "validation" });
    expect(fetchFn).not.toHaveBeenCalled();
    let url = "";
    await core.getDocWalletUsage({ env, workspaceRef: "user-1", period: "2026-12",
      fetchFn: async (u: string) => { url = u; return jsonRes({ success: true, usage: {}, quotas: {} }, 200); } });
    expect(url).toBe("https://dw.example/api/service/v1/usage?workspace_ref=nexjud%3Auser-1&period=2026-12");
    const seen = new Set<string>(); let processed = 0;
    const store = { claim: async (id: string) => !seen.has(id) && (seen.add(id), true) };
    await core.processDocWalletWebhookOnce("e1", store, async () => { processed++; });
    const replay = await core.processDocWalletWebhookOnce("e1", store, async () => { processed++; });
    expect(replay.duplicate).toBe(true); expect(processed).toBe(1);
  });
});
