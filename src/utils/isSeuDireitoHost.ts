// Subdomínio próprio do "Seu Direito by NexJud": seudireito.nexjudsolucoes.com.br.
// O site do NexJud é um único deploy no Netlify (SPA, /* -> /index.html); o
// subdomínio é um alias do mesmo site no painel da Netlify + CNAME no DNS, e
// esta função decide, pelo host, se o visitante vê a superfície pública do
// Seu Direito ou a página principal do NexJud. Nada da página principal
// muda: a rota /seu-direito foi removida dela (ver src/App.tsx).

export const SEU_DIREITO_HOST = "seudireito.nexjudsolucoes.com.br"

export function isSeuDireitoHost(hostname: string): boolean {
  return String(hostname || "").trim().toLowerCase() === SEU_DIREITO_HOST
}
