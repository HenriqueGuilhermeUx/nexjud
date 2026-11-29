// Chamada única ao modelo com resposta em JSON. Devolve null em qualquer falha
// (sem chave, timeout, resposta inválida) para que cada função decida o texto padrão.

// deno-lint-ignore no-explicit-any
type Any = any

export type JsonChatOptions = {
  system: string
  user: string
  maxTokens?: number
  timeoutMs?: number
  temperature?: number
  model?: string
}

export async function chatJson<T = Any>(options: JsonChatOptions): Promise<T | null> {
  const key = Deno.env.get("OPENAI_API_KEY")
  if (!key) return null
  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(options.timeoutMs ?? 60_000),
      body: JSON.stringify({
        model: options.model ?? "gpt-4.1-mini",
        temperature: options.temperature ?? 0.2,
        max_tokens: options.maxTokens ?? 2_000,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: options.system },
          { role: "user", content: options.user },
        ],
      }),
    })
    if (!response.ok) {
      console.error("openai", response.status, (await response.text()).slice(0, 300))
      return null
    }
    const data = await response.json()
    return JSON.parse(data?.choices?.[0]?.message?.content || "null") as T
  } catch (error) {
    console.error("openai", error instanceof Error ? error.message : String(error))
    return null
  }
}

/** Conta chamadas recentes de uma rota para limitar o uso diário por usuário. */
export async function usageCount(admin: Any, userId: string, route: string, hours = 24): Promise<number> {
  const { count } = await admin
    .from("provider_usage")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("route", route)
    .gte("created_at", new Date(Date.now() - hours * 3_600_000).toISOString())
  return count || 0
}

export async function logUsage(admin: Any, userId: string, route: string) {
  await admin.from("provider_usage").insert({ user_id: userId, provider: "openai", route, credits_cents: 0 })
}
