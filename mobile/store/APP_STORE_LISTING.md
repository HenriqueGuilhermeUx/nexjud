# App Store — NexJud (iPhone), versão 1.2.0 (build 8)

O iOS é o **app gratuito de acesso à conta NexJud** (App Review 3.1.3(f), "Free Stand-alone Apps"):
- no iPhone não há compra, preço, plano, teste grátis nem botão para assinar;
- não há cadastro: só entra quem já tem conta NexJud;
- não há link para páginas de venda (só Privacidade, Termos e Excluir conta);
- é só para iPhone (`supportsTablet: false`), então não precisa de capturas de iPad.

## Campos da página do produto (Português do Brasil)

**Nome:** NexJud
**Subtítulo (30):** Intimações, prazos e processos

**Texto promocional (170):**
Intimações do DJEN em nome da sua OAB, com o prazo já contado, e as novidades dos seus processos explicadas em português simples.

**Descrição:**
O NexJud é o aplicativo do advogado para acompanhar processos e prazos pelo celular. Entre com a sua conta NexJud e tenha no iPhone:

• Intimações e prazos: todo dia buscamos no Diário de Justiça Eletrônico Nacional (DJEN/CNJ) as intimações publicadas em nome da sua OAB e mostramos o prazo contado em dias úteis, com lembrete na agenda. Confirme sempre no sistema do tribunal.
• Meus processos: o que mudou em cada processo, explicado em linguagem simples, com o próximo passo.
• Avisar o cliente: a IA escreve uma mensagem simples sobre a novidade; você revisa e envia pelo WhatsApp ou e-mail.
• Estratégia do caso: decisões recentes publicadas pelo mesmo juízo, com link para cada uma.
• Agenda, casos e assistente jurídico.

O aplicativo é gratuito e serve para acessar uma conta NexJud existente. A inteligência artificial só é usada depois da sua autorização, que pode ser revogada no Perfil. O NexJud não substitui a análise do advogado e não garante resultados.

**Palavras-chave (100):** advogado,intimações,prazos,processos,DJEN,OAB,jurídico,advocacia,tribunal,agenda

**URL de suporte:** https://nexjudsolucoes.com.br/support
**URL de marketing:** deixar em branco (o site tem preços; não é obrigatório)

## Capturas de tela (iPhone 6,9")

Obrigatório: capturas tiradas no próprio iPhone, com a barra de status do iOS (a recusa 2.3.10 foi por imagens com barra do Android).
Tamanho aceito: 1320 × 2868 (iPhone 16/17 Pro Max) ou 1290 × 2796. Tire de 4 a 6, com a conta de revisão:
1. Tela inicial com "Intimações e prazos"
2. Uma intimação com o prazo e o botão "Agenda"
3. "Meus processos" com uma novidade explicada
4. A mensagem para o cliente
5. A estratégia do caso (decisões do juízo)

Não use montagem com moldura de Android, preço, "assine" nem "teste grátis".

## Informações para a revisão

**Início de sessão obrigatório:** marcar. Usuário e senha da conta de revisão (criada no site, com acesso liberado durante a revisão). O próprio Henrique digita a senha no App Store Connect.

**Notas (inglês):**
NexJud is a free companion app for lawyers who already have a NexJud account (Guideline 3.1.3(f), free stand-alone companion to a paid web-based tool). The app contains no purchases, prices, plans, trials, subscription prompts or links to purchase pages, and no account creation. Accounts are created and managed outside the app.

Demo account: see the sign-in fields above.

How to test:
1. Sign in with the demo account.
2. Home > "Intimações e prazos": court notices published in Brazil's official electronic gazette (DJEN, run by the National Council of Justice) for the lawyer's bar number, with the deadline counted in business days. Tap "Agenda" to add the deadline to the calendar.
3. "Avisar cliente" on a notice: the AI drafts a plain-language message for the lawyer's client; the lawyer reviews and shares it. Nothing is sent automatically.
4. AI features ask for explicit consent before sending any data to OpenAI; consent can be revoked in Profile > "Privacidade e IA".
5. Profile > "Excluir conta e dados" deletes the account.

External services: Supabase (authentication and database), OpenAI (AI text, only after consent), DJEN/CNJ public API (court notices), Escavador (case data provider), Resend (daily e-mail digest).
The app works the same in every region; its content is about Brazilian courts and is in Portuguese.

## Resposta à equipe de revisão (inglês)

Hello App Review team,

Thank you for the feedback. We revised the app and the metadata:

Guideline 2.3.10: all screenshots were replaced with screenshots taken on iPhone, showing the actual iOS app in use. The app is now iPhone-only.

Guidelines 3.1.1 and 3.1.3(c): NexJud iOS is now a free stand-alone companion app (Guideline 3.1.3(f)) to the NexJud web tool. Build 8 of version 1.2.0 contains no purchasing of any kind: no prices, plans, trials, subscription status, upgrade prompts, account creation, or links to purchase pages. Users sign in with an existing NexJud account; nothing can be bought or unlocked in the app and there are no calls to action to buy outside the app.

The App Review Information section has a demo account and step-by-step instructions.

Best regards,
Henrique Campos

## Privacidade do app (App Store Connect > Privacidade do app)

A versão offline antiga declarava "nenhum dado coletado". A versão 1.2.0 coleta dados e precisa ser atualizada:
- **Informações de contato: e-mail.** Para a funcionalidade do app; vinculado à pessoa; sem rastreamento.
- **Conteúdo do usuário: outros conteúdos** (casos, anotações, OAB). Para a funcionalidade do app; vinculado à pessoa; sem rastreamento.
- **Identificadores: ID do usuário.** Para a funcionalidade do app; vinculado à pessoa; sem rastreamento.
- **Rastreamento: não.**
