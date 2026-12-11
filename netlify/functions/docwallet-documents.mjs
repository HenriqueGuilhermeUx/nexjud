/**
 * Proxy autenticado NexJud -> DocWallet escondido (rodada 2, contrato real
 * docwallet-backend #41). Auth igual ao nexoffice-health.mjs (Bearer Supabase
 * validado em /auth/v1/user). Workspace = usuario da sessao e plano vem da
 * tabela subscriptions (com o JWT do usuario, RLS) — nunca do corpo.
 * DESLIGADO por padrao: flag off -> 503 sem rede. Chave nunca no browser.
 * ICP exige icpConfirmed=true (confirmacao humana explicita na UI).
 */
import {
  DOCWALLET_PLAN_LIMITS, DocWalletHiddenError, createDocWalletSignature,
  docWalletHiddenEnabled, getDocWalletSignature, getDocWalletUsage,
  resolveDocWalletPlan,
} from "../lib/docwalletHidden.mjs";

function env(name) {
  try { return globalThis.Netlify?.env?.get(name) || process.env[name] || ""; } catch { return ""; }
}
function json(status, body) {
  return new Response(JSON.stringify(body), {
    status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
const serviceEnv = () => ({
  DOCWALLET_HIDDEN_ENABLED: env("DOCWALLET_HIDDEN_ENABLED"),
  DOCWALLET_BASE_URL: env("DOCWALLET_BASE_URL"),
  DOCWALLET_API_KEY: env("DOCWALLET_API_KEY"),
});

async function authenticatedUser(req) {
  const authorization = req.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) return null;
  const token = authorization.slice(7).trim();
  const supabaseUrl = env("VITE_SUPABASE_URL"); const anonKey = env("VITE_SUPABASE_ANON_KEY");
  if (!token || !supabaseUrl || !anonKey) return null;
  try {
    const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: anonKey, authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return null;
    const user = await response.json();
    return user?.id && user?.email ? { ...user, token } : null;
  } catch { return null; }
}

/** Plano da assinatura do usuario (PostgREST com JWT dele; fail-closed). */
async function planForUser(user) {
  const supabaseUrl = env("VITE_SUPABASE_URL"); const anonKey = env("VITE_SUPABASE_ANON_KEY");
  try {
    const q = `user_id=eq.${encodeURIComponent(user.id)}&select=plan,status,active,current_period_end&limit=1`;
    const response = await fetch(`${supabaseUrl}/rest/v1/subscriptions?${q}`, {
      headers: { apikey: anonKey, authorization: `Bearer ${user.token}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return null;
    const rows = await response.json();
    return resolveDocWalletPlan(Array.isArray(rows) ? rows[0] : null);
  } catch { return null; }
}

function sendError(e) {
  if (e instanceof DocWalletHiddenError) {
    const status = e.code === "quota_exceeded" ? 402
      : e.code === "validation" ? 400
      : e.code === "too_large" ? 413
      : e.code === "idempotency_conflict" ? 409
      : e.code === "disabled" || e.code === "not_configured" ? 503 : 502;
    return json(status, { ok: false, error: e.code, message: e.message, limit: e.limit ?? null, quota: e.quota ?? null });
  }
  return json(502, { ok: false, error: "upstream" });
}

export default async (req) => {
  if (!docWalletHiddenEnabled(serviceEnv())) return json(503, { ok: false, error: "disabled" });
  const user = await authenticatedUser(req);
  if (!user) return json(401, { ok: false, error: "unauthorized" });
  const plan = await planForUser(user);
  if (!plan) return json(403, { ok: false, error: "plan_not_included" });

  if (req.method === "GET") {
    const url = new URL(req.url);
    try {
      const signatureId = url.searchParams.get("signatureId");
      if (signatureId) {
        const signature = await getDocWalletSignature(signatureId, { env: serviceEnv() });
        return json(200, { ok: true, plan, signature });
      }
      const backendUsage = await getDocWalletUsage({ env: serviceEnv(), workspaceRef: user.id }).catch(() => null);
      return json(200, { ok: true, plan, limits: DOCWALLET_PLAN_LIMITS[plan], backendUsage });
    } catch (e) { return sendError(e); }
  }
  if (req.method !== "POST") return json(405, { ok: false, error: "method_not_allowed" });

  let body;
  try { body = await req.json(); } catch { return json(400, { ok: false, error: "invalid_json" }); }
  const signatureMode = body.signatureMode === "icp" ? "icp" : "electronic";
  if (signatureMode === "icp" && typeof body.pdfBase64 !== "string")
    return json(400, { ok: false, error: "icp_requires_pdf",
      message: "Assinatura ICP-Brasil exige o PDF original." });
  if (signatureMode === "icp" && body.icpConfirmed !== true)
    return json(400, { ok: false, error: "icp_confirmation_required",
      message: "Assinatura ICP-Brasil exige confirmacao explicita." });
  const externalRef = String(body.externalRef || "").trim();
  const title = String(body.title || "").trim();
  if (!externalRef || externalRef.length > 120 || !title || title.length > 240)
    return json(400, { ok: false, error: "validation", message: "Informe referencia e titulo." });
  try {
    const out = await createDocWalletSignature({
      // workspace = usuario da sessao; plano de subscriptions; limites
      // derivados da tabela no nucleo, nunca do corpo do browser.
      externalRef, workspaceRef: user.id, planCode: plan, title,
      contentText: typeof body.contentText === "string" ? body.contentText : undefined,
      pdfBase64: typeof body.pdfBase64 === "string" ? body.pdfBase64 : undefined,
      filename: typeof body.filename === "string" ? body.filename : undefined,
      parties: Array.isArray(body.parties) ? body.parties.slice(0, 20) : [],
      signatureMode,
    }, { env: serviceEnv() });
    return json(201, { ok: true, plan, ...out });
  } catch (e) { return sendError(e); }
};
