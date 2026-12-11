/**
 * "Documentos e assinaturas" dentro do NexJud (frente D) — UI minima, sem
 * marca DocWallet. Desligada por padrao (VITE_DOCWALLET_HIDDEN_ENABLED).
 * Montar numa pagina do dashboard apos review (nao feito nesta PR para nao
 * tocar nas paginas das PRs Seu Direito/Maya abertas).
 */
import { DOCWALLET_PLAN_LIMITS, docWalletUiEnabled, type DocWalletPlanCode } from "../lib/docwalletHidden";

export default function DocumentosAssinaturas({ planCode = "pro" }: { planCode?: DocWalletPlanCode }) {
  if (!docWalletUiEnabled()) return null;
  const l = DOCWALLET_PLAN_LIMITS[planCode];
  return (
    <section>
      <h2>Documentos e assinaturas</h2>
      <p>Contratos de honorarios, procuracoes e termos do cliente, com assinatura
        eletronica ou ICP-Brasil e trilha de evidencias.</p>
      <p>Franquia mensal do plano: {l.documents} documentos, {l.electronicSignatures} assinaturas
        eletronicas, {l.icpSignatures} ICP-Brasil.</p>
      {/* TODO: criar/listar via /.netlify/functions/docwallet-documents (Bearer Supabase) */}
    </section>
  );
}
