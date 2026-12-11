/**
 * DocWallet "escondido" no NexJud — nucleo server-side (frente D 11/12/2026,
 * reconciliado na rodada 2 contra o contrato REAL da PR docwallet-backend #41,
 * dw_service_api.py). Backend segue draft e com
 * DOCWALLET_SERVICE_API_ENABLED=false (rotas 404 la); aqui tambem DESLIGADO
 * por padrao: sem DOCWALLET_HIDDEN_ENABLED=true nenhuma rede. A chave
 * DOCWALLET_API_KEY vive so na Netlify Function, nunca no browser.
 *
 * Contrato real: Bearer dwsk_<prefix>.<segredo> (produto vem da conta da
 * chave, sem X-DocWallet-Product); documento e assinatura sao chamadas
 * separadas; quota agregada da conta do produto/mes (nao por workspace);
 * webhook so signature.completed. Detalhe em docs/DOCWALLET-ESCONDIDO.md.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const DOCWALLET_PRODUCT = "nexjud";
/** Limites mensais por plano (por escritorio): documentos / eletronicas / ICP.
 *  Custo Lacuna R$ 0,50/ICP => teto entre 2,5% e 4,0% do preco.
 *  Plano real enterprise_plus mapeia para "plus" (ver resolveDocWalletPlan). */
export const DOCWALLET_PLAN_LIMITS = {
  pro: { documents: 300, electronicSignatures: 30, icpSignatures: 10 },
  intelligence: { documents: 1000, electronicSignatures: 80, icpSignatures: 25 },
  enterprise: { documents: 3000, electronicSignatures: 200, icpSignatures: 60 },
  plus: { documents: 10000, electronicSignatures: 500, icpSignatures: 120 },
};

/** subscription.plan/status do NexJud -> franquia DocWallet ou null.
 *  trial/cancelado/vencido nao tem franquia (quem paga usa). */
export function resolveDocWalletPlan(subscription, now = Date.now()) {
  if (!subscription) return null;
  const plan = subscription.plan === "enterprise_plus" ? "plus" : subscription.plan;
  if (!(plan in DOCWALLET_PLAN_LIMITS)) return null;
  if (subscription.status !== "active" && subscription.status !== "trialing") return null;
  if (subscription.status === "trialing" && subscription.plan === "trial") return null;
  const end = subscription.current_period_end ? Date.parse(subscription.current_period_end) : null;
  if (end && Number.isFinite(end) && end < now && subscription.status !== "active") return null;
  return plan;
}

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
  constructor(code, message, extra = {}) {
    super(message); this.code = code; this.status = extra.status; this.limit = extra.limit; this.quota = extra.quota; this.quota = extra.quota;
  }
}

/** Rodada 3 (contrato novo #41): workspace_ref estavel, prefixado pelo
 *  produto, derivado SO da sessao no servidor (id interno do profissional/
 *  condominio/usuario/organizacao). Nunca e-mail/CPF/nome, nunca do corpo
 *  livre do browser. workspace_limits sai da tabela do plano de origem
 *  (planCode resolvido no servidor), nunca de limites enviados pelo cliente. */
export function docWalletWorkspaceRef(internalId) {
  const id = String(internalId ?? "").trim();
  if (!id || id.length > 120 || /[@\s]/.test(id))
    throw new DocWalletHiddenError("validation", "workspace invalido (use id interno da sessao, sem PII).");
  return id.startsWith(`${DOCWALLET_PRODUCT}:`) ? id : `${DOCWALLET_PRODUCT}:${id}`;
}
export function workspaceLimitsForPlan(plan) {
  const l = DOCWALLET_PLAN_LIMITS[plan];
  if (!l) throw new DocWalletHiddenError("validation", "Plano sem franquia de documentos.");
  return { documents: l.documents, electronic_signatures: l.electronicSignatures, icp_signatures: l.icpSignatures };
}
const QUOTA_METRIC_LABEL = {
  documents: "documentos", electronic_signatures: "assinaturas eletronicas",
  signatures: "assinaturas eletronicas", icp_signatures: "assinaturas ICP-Brasil", icp: "assinaturas ICP-Brasil",
};
/** 402 novo {scope,metric,limit,used,workspace_ref,period} (+ legado limit{kind}). */
export function parseDocWalletQuota(body) {
  const legacy = body?.limit && typeof body.limit === "object" ? body.limit : {};
  return {
    scope: body?.scope === "account" ? "account" : "workspace",
    metric: String(body?.metric ?? legacy.kind ?? "documents"),
    limit: body?.limit != null && typeof body.limit !== "object" ? Number(body.limit)
      : legacy.limit != null ? Number(legacy.limit) : null,
    used: Number(body?.used ?? legacy.used ?? 0),
    workspaceRef: body?.workspace_ref ? String(body.workspace_ref) : undefined,
    period: body?.period ? String(body.period) : undefined,
  };
}
export function docWalletQuotaMessage(q) {
  const label = QUOTA_METRIC_LABEL[q.metric] ?? q.metric;
  const frac = q.limit != null ? ` (${q.used}/${q.limit} neste mes)` : "";
  return q.scope === "account"
    ? `Limite geral do servico de ${label} atingido${frac}. Tente novamente no proximo periodo ou fale com o suporte.`
    : `Franquia mensal do seu plano acabou para ${label}${frac}. Aguarde o proximo mes ou faca upgrade do plano.`;
}
/** Dedupe idempotente de webhook: store.claim(eventId) persiste (insert com
 *  unique) e retorna true so na 1a vez; replay retorna false e NAO reprocessa
 *  (receiver responde 200). Se o handler falhar, release (se houver) libera
 *  p/ o retry do emissor reprocessar. */
export async function processDocWalletWebhookOnce(eventId, store, handler) {
  if (!(await store.claim(eventId))) return { duplicate: true };
  try { return { duplicate: false, result: await handler() }; }
  catch (e) { await store.release?.(eventId).catch(() => {}); throw e; }
}

export function docWalletIdempotencyKey(workspaceRef, externalRef, kind = "sig") {
  const raw = `${DOCWALLET_PRODUCT}:${workspaceRef}:${kind}:${externalRef}`;
  return raw.length <= 180 ? raw
    : `${DOCWALLET_PRODUCT}:${createHash("sha256").update(raw).digest("hex")}`;
}

function requireEnabledConfigured(env) {
  if (!docWalletHiddenEnabled(env))
    throw new DocWalletHiddenError("disabled", "Documentos/assinaturas ainda nao habilitados.");
  if (!docWalletHiddenConfigured(env))
    throw new DocWalletHiddenError("not_configured", "Integracao de documentos nao configurada.");
  return String(env.DOCWALLET_BASE_URL).replace(/\/$/, "");
}

async function serviceRequest(path, init, { env = process.env, fetchFn = fetch } = {}) {
  const base = requireEnabledConfigured(env);
  let res;
  try {
    res = await fetchFn(`${base}${path}`, {
      method: init.method,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${env.DOCWALLET_API_KEY}`,
        ...(init.idempotencyKey ? { "idempotency-key": init.idempotencyKey } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new DocWalletHiddenError("upstream", "Nao foi possivel falar com o servico de documentos.");
  }
  const body = await res.json().catch(() => ({}));
  if (res.ok && body?.success !== false) return body;
  const backendError = typeof body?.error === "string" ? body.error : "";
  if (res.status === 402 && body?.code === "service_quota") {
    const quota = parseDocWalletQuota(body);
    throw new DocWalletHiddenError("quota_exceeded", docWalletQuotaMessage(quota), { status: 402, limit: body.limit, quota });
  }
  if (res.status === 401) throw new DocWalletHiddenError("auth", "Chave de servico invalida ou expirada.", { status: 401 });
  if (res.status === 403) throw new DocWalletHiddenError("forbidden", backendError || "Chave sem permissao.", { status: 403 });
  if (res.status === 404) throw new DocWalletHiddenError("not_found", "Recurso nao encontrado (ou servico desligado no backend).", { status: 404 });
  if (res.status === 409) throw new DocWalletHiddenError("idempotency_conflict", "Mesma referencia ja usada com outro conteudo.", { status: 409 });
  if (res.status === 413) throw new DocWalletHiddenError("too_large", "Documento maior que 25 MB.", { status: 413 });
  if (res.status === 400) throw new DocWalletHiddenError("validation", backendError || "Dados invalidos.", { status: 400 });
  throw new DocWalletHiddenError("upstream", `Servico de documentos respondeu ${res.status}.`, { status: res.status });
}

function validateContent(input, what) {
  if (Boolean(input.contentText?.trim()) === Boolean(input.pdfBase64))
    throw new DocWalletHiddenError("validation", `Informe exatamente um de texto ou PDF para ${what}.`);
}

/** POST /api/service/v1/documents — so guarda, NAO assina. */
export async function createDocWalletDocument(input, opts = {}) {
  validateContent(input, "o documento");
  const externalRef = `${input.workspaceRef}:${input.externalRef}`;
  const body = await serviceRequest("/api/service/v1/documents", {
    method: "POST",
    idempotencyKey: docWalletIdempotencyKey(input.workspaceRef, input.externalRef, "doc"),
    body: {
      title: input.title, external_ref: externalRef,
      workspace_ref: docWalletWorkspaceRef(input.workspaceRef),
      workspace_limits: workspaceLimitsForPlan(input.planCode),
      ...(input.pdfBase64
        ? { pdf_base64: input.pdfBase64, filename: input.filename || "documento.pdf" }
        : { content_text: input.contentText, filename: input.filename || "documento.txt" }),
    },
  }, opts);
  const d = body.document ?? {};
  return {
    documentId: String(d.id ?? ""), title: String(d.title ?? input.title),
    filename: String(d.filename ?? ""), sha256: String(d.sha256 ?? ""),
    sizeBytes: Number(d.sizeBytes ?? 0), externalRef: String(d.externalRef ?? externalRef),
  };
}

/** POST /api/service/v1/signatures — content (texto) ou pdf_base64 (PDF real). */
export async function createDocWalletSignature(input, opts = {}) {
  validateContent(input, "a assinatura");
  if (input.signatureMode === "icp" && !input.pdfBase64)
    throw new DocWalletHiddenError("validation", "Assinatura ICP-Brasil exige o PDF original (pdf_base64); texto so vai na eletronica.");
  const parties = (input.parties ?? [])
    .map((p) => ({ name: String(p.name ?? "").trim(),
      email: String(p.email ?? "").trim().toLowerCase(), phone: String(p.phone ?? "").trim() }))
    .filter((p) => p.name && (p.email || p.phone));
  if (!parties.length)
    throw new DocWalletHiddenError("validation", "Informe pelo menos uma parte com nome e e-mail ou telefone.");
  const env = opts.env ?? process.env;
  const base = requireEnabledConfigured(env);
  const body = await serviceRequest("/api/service/v1/signatures", {
    method: "POST",
    idempotencyKey: docWalletIdempotencyKey(input.workspaceRef, input.externalRef),
    body: {
      title: input.title, signature_mode: input.signatureMode,
      workspace_ref: docWalletWorkspaceRef(input.workspaceRef),
      workspace_limits: workspaceLimitsForPlan(input.planCode),
      parties: parties.map((p) => ({ name: p.name, email: p.email, ...(p.phone ? { phone: p.phone } : {}) })),
      ...(input.pdfBase64
        ? { pdf_base64: input.pdfBase64, filename: input.filename || "documento.pdf" }
        : { content: input.contentText }),
    },
  }, opts);
  const s = body.signature ?? {};
  return {
    signatureId: String(s.id ?? ""), title: String(s.title ?? input.title),
    status: String(s.status ?? "pending"), mode: String(s.mode ?? input.signatureMode),
    sourceKind: String(s.source?.kind ?? (input.pdfBase64 ? "uploaded_pdf" : "text_fallback")),
    externalRef: `${input.workspaceRef}:${input.externalRef}`,
    parties: (Array.isArray(s.parties) ? s.parties : []).map((p) => ({
      id: String(p.id ?? ""), name: String(p.name ?? ""), email: String(p.email ?? ""),
      signUrl: p.url ? `${base}${String(p.url).startsWith("/") ? "" : "/"}${p.url}` : "",
    })),
  };
}

export async function getDocWalletDocument(documentId, opts = {}) {
  return (await serviceRequest(`/api/service/v1/documents/${encodeURIComponent(documentId)}`, { method: "GET" }, opts)).document;
}
export async function getDocWalletSignature(signatureId, opts = {}) {
  return (await serviceRequest(`/api/service/v1/signatures/${encodeURIComponent(signatureId)}`, { method: "GET" }, opts)).signature;
}
/** GET /api/service/v1/usage?workspace_ref=&period=YYYY-MM (rodada 3). */
export async function getDocWalletUsage(opts = {}) {
  const q = new URLSearchParams();
  if (opts.workspaceRef) q.set("workspace_ref", docWalletWorkspaceRef(opts.workspaceRef));
  if (opts.period) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(opts.period))
      throw new DocWalletHiddenError("validation", "period deve ser YYYY-MM.");
    q.set("period", opts.period);
  }
  const body = await serviceRequest(`/api/service/v1/usage${q.size ? `?${q}` : ""}`, { method: "GET" }, opts);
  return {
    product: String(body.product ?? DOCWALLET_PRODUCT),
    originPlan: String(body.originPlan ?? ""), period: String(body.period ?? ""),
    usage: body.usage ?? {}, quotas: body.quotas ?? {},
  };
}

/** Webhook real: so signature.completed; X-DocWallet-Signature t=,v1= HMAC
 *  de "t.rawBody", janela 5 min. Dedupe pelo eventId. */
export function verifyDocWalletWebhook(rawBody, header, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(",").map((s) => s.trim().split("=", 2)));
  const t = Number(parts.t); const v1 = parts.v1 ?? "";
  if (!Number.isFinite(t) || Math.abs(nowSeconds - t) > 300 || !/^[0-9a-f]{64}$/.test(v1)) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  return timingSafeEqual(Buffer.from(expected), Buffer.from(v1));
}

export function parseDocWalletWebhook(rawBody) {
  try {
    const b = JSON.parse(rawBody);
    if (b?.type !== "signature.completed" || !b?.eventId || !b?.signature?.id) return null;
    return {
      eventId: String(b.eventId), type: b.type, product: String(b.product ?? ""),
      signature: {
        id: String(b.signature.id), title: String(b.signature.title ?? ""),
        status: String(b.signature.status ?? "completed"),
        finalHash: b.signature.finalHash ?? null, completedAt: b.signature.completedAt ?? null,
      },
    };
  } catch { return null; }
}
