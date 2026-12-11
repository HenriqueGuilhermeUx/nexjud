/**
 * DocWallet "escondido" no NexJud — nucleo server-side (frente D, 11/12/2026).
 * Contrato proposto da frente A (API key por produto + webhook HMAC + quotas);
 * ainda nao esta no main do docwallet-backend. DESLIGADO por padrao:
 * sem DOCWALLET_HIDDEN_ENABLED=true nenhuma chamada de rede acontece.
 * A chave (DOCWALLET_API_KEY) vive so na Netlify Function, nunca no browser.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const DOCWALLET_PRODUCT = "nexjud";
/** Limites mensais por plano: documentos / assin. eletronicas / assin. ICP.
 *  Custo Lacuna R$ 0,50/ICP => teto de custo entre 2,5% e 4,0% do preco. */
export const DOCWALLET_PLAN_LIMITS = {
  pro: { documents: 300, electronicSignatures: 30, icpSignatures: 10 },
  intelligence: { documents: 1000, electronicSignatures: 80, icpSignatures: 25 },
  enterprise: { documents: 3000, electronicSignatures: 200, icpSignatures: 60 },
  plus: { documents: 10000, electronicSignatures: 500, icpSignatures: 120 },
};

export const docWalletHiddenEnabled = (env = process.env) =>
  env.DOCWALLET_HIDDEN_ENABLED === "true";
export const docWalletHiddenConfigured = (env = process.env) =>
  Boolean(env.DOCWALLET_BASE_URL && env.DOCWALLET_API_KEY);

export function checkDocWalletQuota(plan, usage, kind) {
  const limits = DOCWALLET_PLAN_LIMITS[plan];
  if (!limits) return { allowed: false, limit: 0, used: 0, warn80: false };
  const limit = kind === "document" ? limits.documents
    : kind === "electronic" ? limits.electronicSignatures : limits.icpSignatures;
  const used = kind === "document" ? usage.documents
    : kind === "electronic" ? usage.electronicSignatures : usage.icpSignatures;
  return { allowed: used < limit, limit, used, warn80: limit > 0 && used / limit >= 0.8 };
}

export class DocWalletHiddenError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export async function createDocWalletDocument(input, { env = process.env, fetchFn = fetch } = {}) {
  if (!docWalletHiddenEnabled(env))
    throw new DocWalletHiddenError("disabled", "Documentos/assinaturas ainda nao habilitados.");
  if (!docWalletHiddenConfigured(env))
    throw new DocWalletHiddenError("not_configured", "Integracao de documentos nao configurada.");
  const base = String(env.DOCWALLET_BASE_URL).replace(/\/$/, "");
  const res = await fetchFn(`${base}/api/service/v1/documents`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${env.DOCWALLET_API_KEY}`,
      "x-docwallet-product": DOCWALLET_PRODUCT,
      "idempotency-key": `${DOCWALLET_PRODUCT}:${input.externalRef}`,
    },
    body: JSON.stringify({
      external_ref: input.externalRef, title: input.title, kind: input.kind,
      content_text: input.contentText ?? null, file_base64: input.fileBase64 ?? null,
      parties: input.parties, signature_mode: input.signatureMode,
      workspace_ref: input.workspaceRef, user_ref: input.userRef, plan_code: input.planCode,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => ({}));
  if (res.status === 402 || body?.error === "quota_exceeded")
    throw new DocWalletHiddenError("quota_exceeded", "Franquia mensal do seu plano acabou.");
  if (!res.ok) throw new DocWalletHiddenError("upstream", `DocWallet respondeu ${res.status}.`);
  return {
    documentId: String(body.document?.id ?? body.document_id ?? ""),
    signatureId: body.signature?.id ? String(body.signature.id) : null,
    status: String(body.signature?.status ?? body.document?.status ?? "pending"),
  };
}

/** Webhook: header x-docwallet-signature: t=<unix>,v1=<HMAC-SHA256 de t.rawBody> */
export function verifyDocWalletWebhook(rawBody, header, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(",").map((s) => s.trim().split("=", 2)));
  const t = Number(parts.t); const v1 = parts.v1 ?? "";
  if (!Number.isFinite(t) || Math.abs(nowSeconds - t) > 300 || !/^[0-9a-f]{64}$/.test(v1)) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  return timingSafeEqual(Buffer.from(expected), Buffer.from(v1));
}
