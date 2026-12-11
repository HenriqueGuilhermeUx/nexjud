/**
 * Webhook DocWallet -> NexJud (contrato real backend #41): unico evento
 * signature.completed, HMAC no header X-DocWallet-Signature sobre o corpo
 * cru, retry/backoff no backend — dedupe pelo eventId ao persistir.
 * DESLIGADO por padrao: flag off -> 503. Sem segredo configurado -> 503.
 * Ainda nao persiste (tabela de mapeamento e pendencia antes de ligar);
 * responde 200 apos validar para nao gerar retry infinito no piloto.
 */
import {
  docWalletHiddenEnabled, parseDocWalletWebhook, processDocWalletWebhookOnce,
  verifyDocWalletWebhook,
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
  const headerEventId = req.headers.get("x-docwallet-event-id");
  if (headerEventId && headerEventId !== event.eventId)
    return json(400, { ok: false, error: "event_id_mismatch" });
  // Dedupe persistente por eventId (tabela docwallet_webhook_events,
  // SQL_DOCWALLET_WEBHOOK_EVENTS.sql NAO aplicado) via PostgREST com
  // service role (env server-only). Sem store configurado = 503 (retry do
  // emissor), nunca 200 sem dedupe. Replay = 200 sem reprocessar.
  const supabaseUrl = env("VITE_SUPABASE_URL");
  const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey)
    return json(503, { ok: false, error: "dedupe_store_not_configured" });
  const storeHeaders = { apikey: serviceKey, authorization: `Bearer ${serviceKey}`,
    "content-type": "application/json" };
  const store = {
    claim: async (eventId) => {
      const r = await fetch(`${supabaseUrl}/rest/v1/docwallet_webhook_events`, {
        method: "POST", headers: { ...storeHeaders, prefer: "return=minimal" },
        body: JSON.stringify({ event_id: eventId, event_type: event.type,
          signature_id: event.signature.id }),
        signal: AbortSignal.timeout(8_000),
      });
      if (r.ok) return true;
      if (r.status === 409) return false; // unique event_id = replay
      throw new Error(`dedupe store ${r.status}`);
    },
    release: async (eventId) => {
      await fetch(`${supabaseUrl}/rest/v1/docwallet_webhook_events?event_id=eq.${encodeURIComponent(eventId)}`,
        { method: "DELETE", headers: storeHeaders, signal: AbortSignal.timeout(8_000) });
    },
  };
  try {
    const { duplicate } = await processDocWalletWebhookOnce(event.eventId, store, async () => {
      console.log("[DocWallet webhook] signature.completed", event.eventId);
      // TODO pos-tabela: atualizar contrato local pelo signature.id.
    });
    return json(200, { ok: true, received: true, eventId: event.eventId, duplicate });
  } catch {
    return json(503, { ok: false, error: "dedupe_store_unavailable" });
  }
};
