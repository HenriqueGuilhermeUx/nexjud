/**
 * Proxy autenticado NexJud -> DocWallet escondido (frente D).
 * Padrao de auth igual ao nexoffice-health.mjs (Bearer Supabase validado em
 * /auth/v1/user). DESLIGADO por padrao: flag off -> 503 sem rede externa.
 * A DOCWALLET_API_KEY nunca chega ao browser.
 */
import {
  createDocWalletDocument, docWalletHiddenEnabled, DocWalletHiddenError,
} from "../lib/docwalletHidden.mjs";

function env(name) {
  try { return globalThis.Netlify?.env?.get(name) || process.env[name] || ""; } catch { return ""; }
}
function json(status, body) {
  return new Response(JSON.stringify(body), {
    status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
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
    return user?.id && user?.email ? user : null;
  } catch { return null; }
}

export default async (req) => {
  if (!docWalletHiddenEnabled({
    DOCWALLET_HIDDEN_ENABLED: env("DOCWALLET_HIDDEN_ENABLED"),
  })) return json(503, { ok: false, error: "disabled" });
  if (req.method !== "POST") return json(405, { ok: false, error: "method_not_allowed" });
  const user = await authenticatedUser(req);
  if (!user) return json(401, { ok: false, error: "unauthorized" });
  let body;
  try { body = await req.json(); } catch { return json(400, { ok: false, error: "invalid_json" }); }
  // workspace/usuario vem da sessao, nunca do corpo (anti-spoofing de quota).
  try {
    const out = await createDocWalletDocument({
      externalRef: String(body.externalRef || ""), title: String(body.title || ""),
      kind: String(body.kind || "contract"), contentText: body.contentText ?? null,
      parties: Array.isArray(body.parties) ? body.parties : [],
      signatureMode: body.signatureMode === "icp" ? "icp" : "electronic",
      workspaceRef: user.id, userRef: user.id,
      planCode: String(body.planCode || "pro"),
    }, { env: {
      DOCWALLET_HIDDEN_ENABLED: env("DOCWALLET_HIDDEN_ENABLED"),
      DOCWALLET_BASE_URL: env("DOCWALLET_BASE_URL"),
      DOCWALLET_API_KEY: env("DOCWALLET_API_KEY"),
    }});
    return json(201, { ok: true, ...out });
  } catch (e) {
    if (e instanceof DocWalletHiddenError)
      return json(e.code === "quota_exceeded" ? 402 : 502, { ok: false, error: e.code, message: e.message });
    return json(502, { ok: false, error: "upstream" });
  }
};
