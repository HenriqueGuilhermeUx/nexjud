import "jsr:@supabase/functions-js/edge-runtime.d.ts"
import { createClient } from "jsr:@supabase/supabase-js@2"
import { requireUser } from "../_shared/requireUser.ts"
import { chatJson, logUsage, usageCount } from "../_shared/openai.ts"

// Leitura dos autos: o navegador extrai o texto do PDF (com marcas "--- Página N ---")
// e envia aqui. Devolve resumo, linha do tempo, pedidos, provas e pontos fortes e fracos
// de cada lado, sempre com a página de origem. Guarda só o resultado, nunca o texto.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

const DAILY_LIMIT = 15
const MIN_CHARS = 400
const SINGLE_CALL_CHARS = 380_000
const MAX_CHARS = 600_000

// deno-lint-ignore no-explicit-any
type Any = any

const reply = (status: number, body: unknown) => Response.json(body, { status, headers: corsHeaders })

const SCHEMA = `{
  "resumo": "8 a 12 linhas: do que trata o processo, quem pede o quê, em que fase está e o que foi decidido até aqui",
  "partes": {"autor": "nome ou descrição", "reu": "nome ou descrição", "outros": ["terceiros, MP, perito"]},
  "objeto": "o que se discute, em uma frase",
  "fase": "fase atual (ex.: aguardando sentença, recurso pendente)",
  "valorDaCausa": "se constar, senão null",
  "linhaDoTempo": [{"data": "dd/mm/aaaa ou null", "evento": "o que aconteceu", "pagina": 12}],
  "pedidos": [{"pedido": "texto curto", "pagina": 3}],
  "provas": [{"prova": "documento, testemunha, perícia", "favorece": "autor|reu|neutro", "pagina": 40}],
  "decisoes": [{"data": "dd/mm/aaaa", "resumo": "o que foi decidido", "pagina": 88}],
  "pontosFortes": {"autor": [{"ponto": "...", "pagina": 5}], "reu": [{"ponto": "...", "pagina": 61}]},
  "pontosFracos": {"autor": [{"ponto": "...", "pagina": 5}], "reu": [{"ponto": "...", "pagina": 61}]},
  "pendencias": ["o que está pendente no processo"],
  "proximosPassos": ["próximo passo prático para o advogado"],
  "alertas": ["prazos em aberto, nulidades, prescrição, documentos faltando"]
}`

const SYSTEM =
  "Você é um advogado brasileiro sênior lendo autos de um processo para um colega. " +
  "Use SOMENTE o que está no texto. O texto tem marcas '--- Página N ---': informe a página de cada item; se não souber, use null. " +
  "Não invente datas, nomes, valores nem decisões. Não estime chances de êxito e não use percentuais. " +
  "Seja específico e útil: linha do tempo com até 25 eventos importantes em ordem cronológica, até 12 pedidos, até 15 provas, " +
  "até 6 pontos fortes e 6 pontos fracos por lado. Responda em JSON exatamente neste formato: " + SCHEMA

function pageRange(text: string) {
  const pages = [...text.matchAll(/---\s*P[áa]gina\s+(\d+)\s*---/gi)].map((m) => Number(m[1]))
  return pages.length ? { first: Math.min(...pages), last: Math.max(...pages) } : null
}

/** Mantém o começo (petição inicial e contestação) e o fim (decisões mais recentes). */
function fitText(text: string): { text: string; omitted: string | null } {
  if (text.length <= MAX_CHARS) return { text, omitted: null }
  const head = text.slice(0, 200_000)
  const tail = text.slice(text.length - (MAX_CHARS - 200_000))
  const middle = pageRange(text.slice(200_000, text.length - (MAX_CHARS - 200_000)))
  const omitted = middle ? `páginas ${middle.first} a ${middle.last}` : "um trecho do meio"
  return { text: `${head}\n\n[TRECHO OMITIDO: ${omitted}]\n\n${tail}`, omitted }
}

function splitByPages(text: string, parts: number): string[] {
  const size = Math.ceil(text.length / parts)
  const out: string[] = []
  let start = 0
  while (start < text.length) {
    let end = Math.min(text.length, start + size)
    if (end < text.length) {
      const marker = text.lastIndexOf("--- Página", end)
      if (marker > start + size * 0.6) end = marker
    }
    out.push(text.slice(start, end))
    start = end
  }
  return out
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders })
  const auth = await requireUser(req, corsHeaders)
  if (!auth.ok) return auth.response

  const body = await req.json().catch(() => ({}))
  const raw = String(body.text || "")
  if (raw.replace(/---\s*P[áa]gina\s+\d+\s*---/gi, "").trim().length < MIN_CHARS) {
    return reply(400, { error: "Não conseguimos ler texto suficiente neste arquivo. Se for um PDF escaneado, use a opção de leitura de imagem (OCR)." })
  }
  const admin = createClient(Deno.env.get("SUPABASE_URL") || "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "", { auth: { persistSession: false } })
  if ((await usageCount(admin, auth.userId, "case-file-analysis")) >= DAILY_LIMIT) {
    return reply(429, { error: "Você atingiu o limite de leituras de autos de hoje. Tente amanhã." })
  }

  const side = body.side === "autor" || body.side === "reu" ? body.side : null
  const sideNote = side ? `O advogado que pediu a leitura representa o ${side === "autor" ? "autor" : "réu"}: em próximos passos e alertas, pense no lado dele.` : ""
  const { text, omitted } = fitText(raw)

  let result: Any = null
  if (text.length <= SINGLE_CALL_CHARS) {
    result = await chatJson({ system: SYSTEM, user: `${sideNote}\n\nAUTOS:\n${text}`, maxTokens: 9_000, timeoutMs: 130_000, temperature: 0.1 })
  } else {
    // Autos longos: lê em duas partes em paralelo e junta numa leitura final.
    const parts = splitByPages(text, 2)
    const partial = await Promise.all(parts.map((part, i) =>
      chatJson({ system: SYSTEM, user: `Parte ${i + 1} de ${parts.length} dos autos. ${sideNote}\n\nAUTOS:\n${part}`, maxTokens: 7_000, timeoutMs: 90_000, temperature: 0.1 })))
    const ok = partial.filter(Boolean)
    if (ok.length) {
      result = await chatJson({
        system: SYSTEM.replace("Use SOMENTE o que está no texto.", "Você recebe leituras parciais dos mesmos autos, em ordem. Junte-as numa leitura única, sem repetir itens e sem acrescentar nada que não esteja nelas."),
        user: `${sideNote}\n\nLEITURAS PARCIAIS:\n${JSON.stringify(ok)}`,
        maxTokens: 9_000,
        timeoutMs: 40_000,
        temperature: 0.1,
      }) || ok[0]
    }
  }
  if (!result || typeof result !== "object" || !result.resumo) {
    return reply(503, { error: "A leitura não terminou a tempo. Tente de novo; se o arquivo for muito grande, envie só as peças principais." })
  }
  await logUsage(admin, auth.userId, "case-file-analysis")

  const range = pageRange(raw)
  const caseId = typeof body.caseId === "string" && /^[0-9a-f-]{36}$/i.test(body.caseId) ? body.caseId : null
  let ownedCase: string | null = null
  if (caseId) {
    const { data } = await admin.from("legal_cases").select("id").eq("id", caseId).eq("user_id", auth.userId).maybeSingle()
    ownedCase = data?.id ?? null
  }
  const meta = { omitted, pages: range?.last ?? null }
  const { data: saved } = await admin.from("case_file_analyses").insert({
    user_id: auth.userId,
    case_id: ownedCase,
    file_name: String(body.fileName || "autos.pdf").slice(0, 200),
    pages: range?.last ?? null,
    chars: raw.length,
    side,
    result: { ...result, _meta: meta },
  }).select("id,created_at").maybeSingle()

  return reply(200, { id: saved?.id ?? null, result: { ...result, _meta: meta } })
})
