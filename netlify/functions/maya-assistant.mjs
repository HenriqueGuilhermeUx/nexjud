// Maya no NexJud — proxy server-side (Netlify Function).
// Valida o JWT Supabase do advogado, monta SÓ o contexto operacional dele
// (contagens, próximos prazos, movimentações recentes) e chama a função
// nexjud-assistant do Staff com a service key (só no servidor, nunca no cliente).
//
// Privacidade: o contexto leva só metadados operacionais — número do processo,
// vara/tribunal, tipo e data do prazo, título da movimentação. NUNCA vão:
// nome de cliente, texto de intimação, teor de decisão, conteúdo de autos,
// documentos, peças ou mensagens. A Maya só responde, organiza, sugere e
// prepara rascunhos; nada é enviado, protocolado ou publicado por ela.

function env(name) {
  try { return globalThis.Netlify?.env?.get(name) || ''; } catch { return ''; }
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function bearer(req) {
  const authorization = req.headers.get('authorization') || '';
  if (!authorization.startsWith('Bearer ')) return '';
  return authorization.slice(7).trim();
}

async function authenticatedUser(req) {
  const token = bearer(req);
  if (!token) return null;
  const supabaseUrl = env('VITE_SUPABASE_URL');
  const anonKey = env('VITE_SUPABASE_ANON_KEY');
  if (!supabaseUrl || !anonKey) return null;
  try {
    const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: anonKey, authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return null;
    const user = await response.json();
    return user?.id && user?.email ? { user, token } : null;
  } catch {
    return null;
  }
}

function clean(value, max = 200) {
  const text = typeof value === 'string' ? value.trim() : '';
  return text ? text.slice(0, max) : '';
}

async function supabaseRows({ table, query, token, optional = false }) {
  const supabaseUrl = env('VITE_SUPABASE_URL').replace(/\/$/, '');
  const anonKey = env('VITE_SUPABASE_ANON_KEY');
  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/${encodeURIComponent(table)}?${query.toString()}`, {
      headers: { apikey: anonKey, authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) {
      if (optional) return [];
      throw new Error(`supabase_${table}_${response.status}`);
    }
    const data = await response.json().catch(() => []);
    return Array.isArray(data) ? data : [];
  } catch (error) {
    if (optional) return [];
    throw error;
  }
}

// Monta o contexto operacional da Maya a partir das linhas já buscadas.
// Função pura (exportada para teste): não toca em rede, env ou autenticação.
export function buildMayaContext({ cases = [], intimations = [], movements = [], now = new Date() } = {}) {
  const weekAhead = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const openIntimations = Array.isArray(intimations) ? intimations : [];
  const dueThisWeek = openIntimations.filter((item) => {
    if (!item?.due_date) return false;
    const due = new Date(item.due_date);
    return !Number.isNaN(due.getTime()) && due <= weekAhead;
  }).length;

  return {
    counts: {
      activeCases: Array.isArray(cases) ? cases.length : 0,
      openIntimations: openIntimations.length,
      dueThisWeek,
      unreadMovements: Array.isArray(movements) ? movements.length : 0,
    },
    // Só os próximos 10 prazos: data, rótulo, número do processo e tribunal.
    // deadline é o objeto de prazo já contado pelo NexJud (label/days/unit).
    nextDeadlines: openIntimations.slice(0, 10).map((item) => ({
      dueDate: clean(item?.due_date, 40),
      label: clean(item?.deadline?.label || item?.document_type || 'Intimação', 160),
      processNumber: clean(item?.process_number, 40),
      court: clean(item?.court, 120),
    })),
    // Só o título da movimentação + número do processo. O corpo da mensagem
    // pode conter texto jurídico — nunca entra no contexto da Maya.
    recentMovements: (Array.isArray(movements) ? movements : []).slice(0, 10).map((item) => ({
      title: clean(item?.title, 200),
      processNumber: clean(item?.process_number, 40),
      createdAt: clean(item?.created_at, 40),
    })),
    facts: {},
  };
}

export function compactHistory(value) {
  if (!Array.isArray(value)) return [];
  return value
    .slice(-12)
    .filter((item) => item && (item.role === 'user' || item.role === 'assistant') && typeof item.content === 'string')
    .map((item) => ({ role: item.role, content: String(item.content).slice(0, 6000) }));
}

function displayName(user) {
  const metadata = user?.user_metadata || {};
  return String(metadata.full_name || metadata.name || metadata.display_name || user.email?.split('@')[0] || 'Advogado').slice(0, 160);
}

export default async (req) => {
  if (req.method !== 'POST') return json(405, { ok: false, error: 'method_not_allowed' });

  const auth = await authenticatedUser(req);
  if (!auth) return json(401, { ok: false, error: 'unauthorized' });
  const { user, token } = auth;

  const serviceKey = env('STAFF_NEXJUD_SERVICE_KEY');
  const assistantUrl = env('NEXJUD_ASSISTANT_URL') || 'https://app.smartbots.club/.netlify/functions/nexjud-assistant';
  if (!serviceKey) return json(503, { ok: false, error: 'maya_assistant_not_configured' });

  let body;
  try {
    body = await req.json();
  } catch {
    return json(400, { ok: false, error: 'invalid_json' });
  }
  const message = String(body?.message || '').trim();
  if (!message) return json(400, { ok: false, error: 'message_required' });
  if (message.length > 10000) return json(400, { ok: false, error: 'message_too_long' });

  try {
    const [cases, intimations, movements] = await Promise.all([
      supabaseRows({
        table: 'legal_cases',
        token,
        query: new URLSearchParams({
          select: 'id,process_number,court,status,updated_at',
          user_id: `eq.${user.id}`,
          status: 'neq.archived',
          order: 'updated_at.desc',
          limit: '300',
        }),
      }),
      supabaseRows({
        table: 'oab_intimations',
        token,
        optional: true,
        query: new URLSearchParams({
          select: 'process_number,court,document_type,deadline,due_date,status',
          user_id: `eq.${user.id}`,
          status: 'eq.open',
          order: 'due_date.asc',
          limit: '20',
        }),
      }),
      supabaseRows({
        table: 'automation_notifications',
        token,
        optional: true,
        query: new URLSearchParams({
          select: 'id,case_id,title,created_at',
          user_id: `eq.${user.id}`,
          type: 'eq.process_movement',
          read_at: 'is.null',
          order: 'created_at.desc',
          limit: '10',
        }),
      }),
    ]);

    // Liga cada movimentação ao número do processo pelo case_id via mapa local.
    // (A query de notificações não traz o número; o mapa vem dos casos.)
    const processByCaseId = new Map((cases || []).map((c) => [c.id, c.process_number || '']));
    const movementsWithProcess = (movements || []).map((m) => ({
      ...m,
      processNumber: processByCaseId.get(m.case_id) || '',
    }));

    const context = {
      ...buildMayaContext({ cases, intimations, movements: movementsWithProcess }),
      user: { id: user.id, name: displayName(user) },
    };

    const response = await fetch(assistantUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        authorization: `Bearer ${serviceKey}`,
        'x-nexjud-user-id': user.id,
      },
      body: JSON.stringify({
        message,
        conversationHistory: compactHistory(body?.conversationHistory),
        context,
        correlationId: typeof body?.correlationId === 'string' ? body.correlationId.slice(0, 80) : null,
      }),
      signal: AbortSignal.timeout(25_000),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error('[NexJud Maya] assistant error', response.status);
      return json(502, { ok: false, error: 'maya_assistant_unavailable' });
    }
    return json(200, { ok: true, response: String(payload?.response || ''), usage: payload?.usage || null });
  } catch (error) {
    console.error('[NexJud Maya]', error instanceof Error ? error.message.slice(0, 160) : 'unknown');
    return json(502, { ok: false, error: 'maya_assistant_unavailable' });
  }
};

export const config = { path: '/api/maya/assistant' };
