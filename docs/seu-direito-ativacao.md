# Seu Direito — roteiro de ativação (ordem segura)

Autorizado por Henrique em 14/12/2026 ("Pode mergear"), com auditoria e testes antes de cada merge.
Tela fora do iOS 1.3.0; app entra na 1.4 com backend no ar.

## Ordem
1. Backend: migrations `20261210_seu_direito.sql`, `20261211_seu_direito_register.sql`,
   `20261214_seu_direito_antiabuso.sql` no Supabase do NexJud (`zoruralbsxrbsaicihzu`).
2. Deploy da Edge Function `seu-direito` + smoke test (status, ask, register, lead, sensível).
3. Env de alerta: `SEU_DIREITO_ALERT_WEBHOOK_URL` na function (triagem recebe lead/sensível na hora;
   sem ela, o alerta fica registrado como pendente no log — configurar antes de divulgar).
   Opcional: `SEU_DIREITO_GLOBAL_DAILY_CAP` (padrão 300/dia; teto por IP 12/dia no código).
4. Merge web (#144 + gaps) → deploy Netlify → smoke no domínio principal.
5. Merge Pequenas Causas (#148 motor, depois #149 telas) → smoke em `/pequenas-causas` e `/dashboard/pequenas-causas`.
6. App (#143) merge sem entrar na iOS 1.3.0; build 1.4 depois, com backend no ar.
7. WhatsApp (notarizex-ai #47) só com teste corrigido + dedupe; conferir env
   `SEU_DIREITO_SERVICE_KEY` = service_role (não anon) antes de ativar; número dedicado/Kapso conforme decisão.

## DNS do subdomínio — passo do Henrique, por último
1. Netlify → site `nexjud` → Domain management → Add domain alias
   `seudireito.nexjudsolucoes.com.br` → anotar o alvo `<site>.netlify.app`.
2. GoDaddy → DNS de `nexjudsolucoes.com.br` → CNAME, Name `seudireito`, Value = alvo anotado, TTL 1 Hour.
   Não mexer nos registros A do apex/www.
3. Aguardar propagação + certificado automático da Netlify e fazer smoke final no subdomínio antes de divulgar.
