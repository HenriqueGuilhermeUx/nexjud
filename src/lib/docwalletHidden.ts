/**
 * Limites/flag de UI do DocWallet escondido no NexJud (frente D).
 * Espelho de netlify/lib/docwalletHidden.mjs (fonte server-side; plano real
 * enterprise_plus mapeia para "plus" no servidor); a chave de
 * API nunca fica aqui. UI desligada sem VITE_DOCWALLET_HIDDEN_ENABLED=true.
 */
export const DOCWALLET_PLAN_LIMITS = {
  pro: { documents: 300, electronicSignatures: 30, icpSignatures: 10 },
  intelligence: { documents: 1000, electronicSignatures: 80, icpSignatures: 25 },
  enterprise: { documents: 3000, electronicSignatures: 200, icpSignatures: 60 },
  plus: { documents: 10000, electronicSignatures: 500, icpSignatures: 120 },
} as const;
export type DocWalletPlanCode = keyof typeof DOCWALLET_PLAN_LIMITS;
export const docWalletUiEnabled = () =>
  (import.meta.env as Record<string, string | undefined>).VITE_DOCWALLET_HIDDEN_ENABLED === "true";
