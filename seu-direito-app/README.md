# Seu Direito by NexJud (app Android)

App novo e separado do NexJud Companion. Pacote: `com.nexjud.seudireito`.
Expo SDK 55 / React Native 0.83 / React 19.2 / TypeScript. Sem biblioteca de
navegação: 3 abas com estado próprio (Perguntar, Pequenas Causas, Ajuda).

## O que é

IA jurídica gratuita para o cidadão: 3 perguntas/dia, 6/dia após cadastro
simples (nome + e-mail + consentimento). Temas: trabalho, consumidor,
família, INSS, dívidas e trânsito. Resposta em 3 partes (o que a lei diz, o
que significa, próximos passos) com fontes.

Módulo **Pequenas Causas** (piloto TJSP, 4 tipos de consumo: compra não
entregue/defeito, cobrança indevida/negativação, voo, serviço não prestado)
até a "porta de saída": triagem local determinística (até 20 salários
mínimos sem advogado; 20–40 com advogado; acima/complexo/perícia →
encaminhamento consentido, sem esconder Defensoria/Juizado), checklist de
provas, documento montado localmente com conferência anti-invenção
(recusa valor/data/citação fora do caso), compartilhar/copiar e orientação
de protocolo. Quem decide e protocola é o cidadão — sem login, senha,
certificado ou clique por ele.

> Esta IA informa e organiza — não é advogada e não substitui uma consulta
> jurídica. Não prometemos resultado, prazo certo ou valor de indenização.

Backend: Edge Function `seu-direito` no Supabase (produção). Limites e
anti-abuso são do servidor; o app guarda só um `anonymous_id` persistente
no aparelho (AsyncStorage).

## Como rodar

Pré-requisitos: Node 20.19+ (SDK 55) e npm.

```bash
cd seu-direito-app
npm install
npm run assets      # regenera icon/adaptive-icon/splash (Node puro, sem deps)
npm run typecheck   # tsc --noEmit
npm run test:logic  # asserts da lógica pura (src/logic.test.ts)
npx expo start      # desenvolvimento (Expo Go / dev build)
```

## Build AAB (Android)

Local, com EAS (perfil `production`, app-bundle):

```bash
npx eas build --platform android --profile production
```

Ou pelo GitHub Actions: o arquivo `workflow-seu-direito-app-aab.yml` desta
pasta deve ser posicionado em `.github/workflows/` do repositório. Ele roda
na branch `feat/seu-direito-app-android` (paths `seu-direito-app/**`) e por
`workflow_dispatch`, faz `expo prebuild`, assina o release com os secrets
existentes `ANDROID_KEYSTORE_BASE64/PASSWORD` e `ANDROID_KEY_ALIAS/PASSWORD`,
gera o AAB com `gradlew bundleRelease`, confere o manifesto (sem permissões
amplas de mídia) e publica artifact `Seu-Direito-by-NexJud-1.0.0.aab` +
`SHA256SUMS` (retenção de 30 dias).

Antes do primeiro envio à Play Store: rodar `eas init` para vincular o
projeto EAS (não há `projectId` no `app.json`) e confirmar que a chave de
upload é a mesma da conta.

## Limites honestos do MVP

- Pequenas Causas é piloto TJSP e cobre só os 4 tipos de consumo acima.
- A resposta da IA é orientação geral; pode não servir ao caso concreto.
- O salário mínimo é informado e confirmado pela pessoa em fonte oficial —
  o app não embute nem chuta esse valor.
- Indenização só entra se a pessoa decidir pedir, no valor que ela decidir;
  o app não sugere número.
- Sem conta/senha: o cadastro é nome + e-mail + consentimento, só para o
  limite maior de perguntas. Lead para advogado só com consentimento.
- Sem permissões de câmera, microfone ou mídia. Ícone/splash são gerados
  por `scripts/generate-assets.mjs` (PNG via zlib, sem dependências).
