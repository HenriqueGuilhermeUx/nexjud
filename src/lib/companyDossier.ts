import type { Dossier, ProcessKind } from "../../supabase/functions/_shared/companyAnalysis"

// Tipos e textos do dossiê de CNPJ e do monitoramento de devedores (web e PWA).

export type DossierView = Dossier
export type DossierResponse = { dossier: Dossier; fromCache: boolean; monitored: boolean; usage: { used: number; limit: number } }
export type DebtorEvent = { id: string; cnpj: string; process_number: string; kind: ProcessKind; polo: string | null; court: string | null; class_name: string | null; claim_value: number | string | null; started_at: string | null; link: string | null; created_at: string }
export type MonitoredDebtor = { id: string; cnpj: string; company_name: string | null; label: string | null; created_at: string; last_event_at: string | null; monitorStatus: string }
export type DebtorListResponse = { debtors: MonitoredDebtor[]; events: DebtorEvent[]; limit: number; used: number }

export const RISK_TEXT: Record<Dossier["risk"]["level"], { label: string; short: string; tone: string }> = {
  baixo: { label: "Sinal de risco: baixo", short: "risco baixo", tone: "bg-emerald-500/20 text-emerald-200" },
  moderado: { label: "Sinal de risco: moderado", short: "risco moderado", tone: "bg-amber-500/20 text-amber-100" },
  alto: { label: "Sinal de risco: alto", short: "risco alto", tone: "bg-orange-500/25 text-orange-100" },
  critico: { label: "Sinal de risco: crítico", short: "risco crítico", tone: "bg-red-500/25 text-red-100" },
}

export const KIND_TEXT: Record<ProcessKind, string> = {
  recuperacao_judicial: "Recuperação judicial",
  falencia: "Falência",
  execucao_fiscal: "Execução fiscal",
  cobranca: "Cobrança",
  trabalhista: "Trabalhista",
  outro: "Novo processo",
}

/** Máscara progressiva 00.000.000/0000-00. */
export function formatCnpjInput(value: string): string {
  const d = value.replace(/\D/g, "").slice(0, 14)
  return d
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d)/, "$1-$2")
}
