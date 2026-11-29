import { supabase } from "@/lib/supabase"

/** Chama uma Edge Function como o usuário logado e devolve a mensagem de erro em português. */
export async function invokeFunction<T = any>(name: string, body: unknown, fallback = "Não foi possível concluir agora. Tente de novo em instantes."): Promise<{ data: T | null; error: string | null }> {
  try {
    const { data, error } = await supabase.functions.invoke(name, { body })
    if (!error) return { data: data as T, error: null }
    let message = fallback
    try {
      const payload = await (error as any)?.context?.json?.()
      if (typeof payload?.error === "string") message = payload.error
    } catch { /* usa a mensagem padrão */ }
    return { data: null, error: message }
  } catch {
    return { data: null, error: fallback }
  }
}
