/**
 * Webhook DocWallet -> NexJud (contrato real backend #41): unico evento
 * signature.completed, HMAC no header X-DocWallet-Signature sobre o corpo
 * cru, retry/backoff no backend — dedupe pelo eventId ao persistir.
 * DESLIGADO por padrao: flag off -> 503. Sem segredo configurado -> 503.
 * Ainda nao persiste (tabela de mapeamento e pendencia antes de ligar);
 * responde 200 apos validar para nao gerar retry infinito no piloto.
 */
import {
  docWalletHiddenEnabled, parseDocWalletWebhook, verifyDocWalletWebhook,
} from "../lib/docwalletHidden.mjs";

function env(name) {
  try { return globalThis.Netlify?.env?.get(name) || process.env[name] || ""; } catch { return ""; }
}
function json(status, body) {
  return new Response(JSON.stringify(body), {
    status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export default async (req) => {
  if (!docWalletHiddenEnabled({ DOCWALLET_HIDDEN_ENABLED: env("DOCWALLET_HIDDEN_ENABLED") }))
    return json(503, { ok: false, error: "disabled" });
  if (req.method !== "POST") return json(405, { ok: false, error: "method_not_allowed" });
  const secret = env("DOCWALLET_WEBHOOK_SECRET");
  if (!secret) return json(503, { ok: false, error: "not_configured" });
  const rawBody = await req.text();
  if (!verifyDocWalletWebhook(rawBody, req.headers.get("x-docwallet-signature"), secret))
    return json(401, { ok: false, error: "invalid_signature" });
  const event = parseDocWalletWebhook(rawBody);
  if (!event) return json(400, { ok: false, error: "unknown_event" });
  if (event.product && event.product !== "nexjud")
    return json(400, { ok: false, error: "wrong_product" });
  console.log("[DocWallet webhook] signature.completed", event.eventId);
  return json(200, { ok: true, received: true, eventId: event.eventId });
};
