# Gerar o AAB do Seu Direito by NexJud

App novo e separado do NexJud Companion. Pacote `com.nexjud.seudireito`, versão 1.0.0 (versionCode 1).

## Caminho recomendado: GitHub Actions (assinado com a chave de upload já configurada no repo)

O arquivo `workflow-seu-direito-app-aab.yml` nesta pasta é o workflow pronto.
Ele precisa morar em `.github/workflows/seu-direito-app-aab.yml` no repo
`HenriqueGuilhermeUx/nexjud`, na branch `feat/seu-direito-app-android`.
A Muse não conseguiu criar esse arquivo porque o GitHub App dela não tem
permissão de workflows (403 confirmado em 14/12/2026).

Passo único do Henrique (computador, 2 minutos):
1. GitHub → repo nexjud → branch `feat/seu-direito-app-android` → pasta
   `seu-direito-app` → abrir `workflow-seu-direito-app-aab.yml` → copiar tudo.
2. Add file → Create new file → nome `.github/workflows/seu-direito-app-aab.yml`
   → colar → Commit na mesma branch.
3. O push dispara o build. Acompanhar em Actions → "Seu Direito App - AAB".
4. Ao terminar, baixar o artifact `seu-direito-app-aab`:
   `Seu-Direito-by-NexJud-1.0.0.aab` + `SHA256SUMS.txt`.
5. Subir esse AAB como app NOVO na Play Console (teste interno primeiro).

O workflow falha de propósito se os secrets de assinatura
(ANDROID_KEYSTORE_BASE64/PASSWORD, ANDROID_KEY_ALIAS/PASSWORD) não existirem —
AAB sem a chave certa não deve ir para a Play.

## Alternativa: EAS (conta Expo do Henrique)

```bash
cd seu-direito-app
npm install
npx eas-cli login        # conta dona do projeto NexJud Companion
npx eas-cli init         # cria o projeto EAS novo e grava o projectId
node scripts/generate-assets.mjs
npx eas-cli build --platform android --profile production
```

Na primeira vez o EAS pergunta sobre credenciais Android: gerar nova
keystore de upload e guardar. Depois disso, usar sempre a mesma.

## Não fazer

- Não reusar o app NexJud Companion na Play Console: este é outro app.
- O pacote `com.nexjud.seudireito` é imutável depois do primeiro upload.
- Guardar a chave de upload usada no primeiro envio; futuras versões
  precisam da mesma (ou reset formal na Play Console).


<!-- Disparo do build do AAB via GitHub Actions: workflow posicionado em .github/workflows/seu-direito-app-aab.yml nesta branch. -->
