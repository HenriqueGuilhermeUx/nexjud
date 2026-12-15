# Pequenas Causas (Seu Direito + NexJud) — Perguntas e enquadramento proposto para revisão jurídica

**Data:** 14/12/2026 · **Isto NÃO é parecer jurídico.** É o documento de enquadramento proposto e de perguntas objetivas para um advogado revisor responder antes do lançamento do módulo e antes de qualquer cobrança ligada a ele. Nada aqui autoriza lançar, cobrar ou automatizar protocolo.

**Regras já assumidas no desenho** (para o revisor validar ou corrigir): nunca promessa de resultado; âncora de linguagem "seu processo"; número só com julgados e link oficial; implementação nossa, do zero, sem reaproveitar o repo AGPL estudado.

---

## 1. O que o módulo faz (resumo para o revisor)

Duas portas sobre o mesmo pacote do caso:

- **Seu Direito (cidadão):** triagem por regras, entrevista guiada, fundamento com fonte registrada, minuta de petição inicial de JEC em PDF (redação híbrida: script monta partes/pedidos/valores; modelo só fatos/direito cercados), aprovação do cidadão vinculada ao hash do documento e kit de saída com orientação de protocolo. Vai **até a porta de saída**: documento + orientação. **A decisão de protocolar é do cidadão**; não pedimos nem tocamos login, senha, 2FA ou certificado dele e não clicamos por ele em sistema de tribunal. Escopo: JEC até 20 salários mínimos sem advogado, ou com renúncia expressa ao excedente; piloto TJSP; 4 tipos de caso de consumo.
- **NexJud (advogado assinante):** o cliente do advogado preenche por link; o advogado revisa, aprova e assina/protocola como responsável; ao lado, placar da vara por tese (contagens de decisões reais com link). Casos fora do escopo do cidadão (20–40 SM sem renúncia, acima de 40, matéria/réu excluído, perícia, recurso) viram, com consentimento, lead para advogado — sem esconder Defensoria/Juizado.

Fora do MVP: automação de protocolo, JEFAZ/JEF, outros tribunais, recurso, execução.

## 2. Enquadramento proposto (a validar)

**Informação + automação de redação sob responsabilidade do usuário**, apoiado no espaço que a Lei 9.099/1995 abre ao cidadão de ir ao JEC sem advogado até 20 SM:

- O serviço organiza fatos e provas que o usuário fornece, explica em linguagem simples as opções e consequências, e gera uma minuta a partir das decisões dele. Quem ajuíza e responde pelo conteúdo é o usuário.
- Não somos escritório, não há advogado responsável pela minuta na porta do cidadão, e isso é dito de forma visível em toda superfície (disclaimer), sem copy de "advogado IA".
- Decisões jurídicas relevantes ficam explicitamente com o usuário (§4); o sistema não escolhe tese, pedido ou valor por ele.
- Fora do escopo, em dúvida, com a outra parte assistida ou em recurso: encaminhamento ativo para advogado ou Defensoria (§5).

**Perguntas:** (1) Esse enquadramento se sustenta para triagem + entrevista + minuta + orientação de protocolo, nos termos do Estatuto da OAB e do Código de Ética? Onde exatamente ele quebra? (2) Quais elementos do desenho mais aproximam o serviço de consultoria/assessoria jurídica individualizada ou de atividade privativa, e quais ajustes de produto/copy os afastam? (3) O disclaimer proposto basta, ou é preciso termo de responsabilidade específico aceito antes da minuta? Com qual conteúdo mínimo? (4) Há risco de captação de clientela ou publicidade irregular na forma como o funil cidadão → advogado é apresentado? Como apresentar sem infringir o provimento de publicidade da OAB?

## 3. Onde monetizar o cidadão cria exposição OAB

Nosso ponto de maior exposição presumida: **cobrar do cidadão por petição** (por minuta, por caso ou assinatura cujo valor percebido é "a petição pronta"). Serviços semelhantes já foram questionados pela OAB, e o aviso legal do produto estudado registra esse histórico. Desenho atual: **não cobrar do cidadão por petição no MVP**; monetização pelo lado do advogado assinante (NexJud) e por serviços claramente lícitos.

**Perguntas:** (5) Cobrar do cidadão por minuta/pacote do caso configura, na prática, atividade privativa ou captação indevida? Há formato lícito (ex.: ferramenta de organização documental, acompanhamento pós-protocolo, assinatura de informação) e onde fica a fronteira? (6) A monetização via lead qualificado para advogado assinante (fase interna primeiro; depois rodízio por região/especialidade) é lícita? Pode haver remuneração por lead/caso encaminhado, ou só assinatura do advogado pela plataforma? O que deve ser divulgado ao cidadão? (7) Na porta NexJud, o advogado usar minuta gerada a partir de entrevista do cliente dele levanta algum dever específico (revisão, sigilo, responsabilidade pela peça)? O que os termos com o advogado devem registrar? (8) Existe exposição por "exercício ilegal da profissão" para a empresa e/ou sócios se o enquadramento for rechaçado, e quais mitigações documentais (parecer prévio, registros de decisão do usuário, auditoria) o revisor recomenda manter desde o dia um?

## 4. Decisões que ficam com o usuário (a validar)

Desenho: pedidos incluídos, valor de danos morais (não sugerimos número), renúncia ao excedente, justiça gratuita, Juízo 100% Digital, sigilo de condição de saúde, manter/mudar pedido diante de decisões contrárias, aprovar o PDF final e decidir protocolar. Cada decisão é explicada com consequências e registrada com data/hora no pacote.

**Perguntas:** (9) Essa lista cobre as decisões que precisam ser do usuário para sustentar o enquadramento? Falta alguma (ex.: escolha do foro quando há opção, inclusão de réu, tutela de urgência)? (10) Mostrar contagens de decisões reais parecidas (concederam/negaram, com link), sem recomendar valor, é informação lícita ou indução a uma escolha jurídica? Qual a forma segura de apresentar? (11) A explicação de renúncia e o registro do aceite bastam para a validade e para a nossa defesa, ou é preciso confirmação reforçada (texto próprio, dupla confirmação, alerta de irreversibilidade em destaque)? (12) Quando o usuário insiste em pedido/valor que o sistema sinaliza como frágil ou fora do roteiro, o correto é gerar mesmo assim sob responsabilidade dele, recusar, ou encaminhar? Em quais casos cada caminho?

## 5. Encaminhamento para advogado / Defensoria

Desenho: impedimento na triagem, caso fora dos 4 tipos, acima do teto, matéria/réu excluído, perícia, recurso, outra parte com advogado, dúvida do usuário ou sinal de vulnerabilidade → explicação simples + caminhos: advogado (lead consentido), Defensoria Pública e o próprio Juizado/atendimento. O caminho gratuito institucional nunca é escondido para forçar funil.

**Perguntas:** (13) Há dever ou boa prática específica de encaminhamento que devamos formalizar (ex.: sempre indicar Defensoria com contato da comarca, registrar que foi oferecido)? (14) Em quais situações devemos **recusar** gerar a minuta mesmo cabendo no JEC (vulnerabilidade, incapacidade aparente, caso sensível, suspeita de uso por terceiro em nome de outro)? Como detectar uso por terceiro sem criar barreira indevida? (15) A oferta de advogado pós-protocolo (acordo, audiência, recurso) pode ser feita dentro do acompanhamento do seu processo? Com quais limites de abordagem e frequência?

## 6. LGPD

O pacote do caso concentra CPF, endereço, documentos e provas — inclusive dados de terceiros e, às vezes, saúde/financeiro. Diferente de uma ferramenta local, o nosso serviço roda em servidor: base legal, segurança e subprocessadores precisam estar fechados antes do piloto.

**Enquadramento proposto:** consentimento específico e registrado (texto versionado) para uso do serviço e, separado, para lead; minimização (triagem sem identificação); retenção por fase com expiração de triagem não convertida; exclusão a pedido; criptografia, acesso por papel e trilha de acesso; ao modelo de linguagem vai só o recorte necessário.

**Perguntas:** (16) Qual a base legal adequada para cada tratamento: triagem, pacote do caso, minuta, acompanhamento pós-protocolo, lead para advogado, métricas/auditoria? Consentimento é a base certa ou há base melhor para parte disso? (17) Consentimento de lead: conteúdo mínimo, momento da coleta, identificação do destinatário, possibilidade de revogação e o que acontece com o pacote já compartilhado? (18) Retenção: prazos recomendados por fase (triagem abandonada, caso entregue e não protocolado, caso protocolado, lead não convertido) e dever de guardar algo por prazo legal? (19) Subprocessadores (provedor do modelo de linguagem, WhatsApp/SmartBots, armazenamento, e-mail): o que exigir contratualmente, o que divulgar ao titular e há dado que não deve ir ao modelo em hipótese alguma? (20) Dados de terceiros nas provas (réu, testemunhas, familiares em prints): base para tratar, dever de minimização/redação e como orientar o usuário sobre o que enviar? (21) Dados sensíveis que podem aparecer (saúde em pedido de prioridade/sigilo, financeiro): tratamento específico, consentimento destacado ou nem coletar? (22) Direitos do titular na prática: exclusão do pacote apaga também minuta aprovada e registros de consentimento/auditoria? O que pode/deve ser retido como prova de cumprimento? (23) Incidente e encarregado: o módulo exige RIPD, encarregado nomeado ou comunicação específica dado o volume/natureza no piloto?

## 7. Termos do tribunal e guia assistido

MVP sem automação: kit + orientação passo a passo; o cidadão protocola (balcão/atendimento ou online com certificado ICP-Brasil A1/A3 em nome dele). Fase futura cogitada: ficha guiada tela a tela e, só onde for tolerado, preenchimento assistido na sessão do usuário, com humano logando e clicando o ato final.

**Perguntas:** (24) Orientar passo a passo o preenchimento no sistema do tribunal (guia/ficha com os valores exatos do pacote, usuário digitando) levanta questão de termos de uso do TJSP/eproc ou de responsabilidade? (25) Para uma eventual fase de preenchimento assistido automatizado na sessão do próprio usuário: o que verificar nos termos do tribunal, e há precedente de tolerância ou vedação? Quais travas o revisor exigiria (humano no login e no clique final, falha fechada, registro)? (26) Consultar jurisprudência na fonte oficial pública com cache, limites e pausa: há restrição de uso/raspagem a respeitar e como documentar a conformidade? (27) Podemos usar nome/marca do tribunal e do Juizado na orientação ("kit para o JEC do TJSP")? Quais cuidados de não-implicação de vínculo oficial?

## 8. Perguntas objetivas finais para o advogado revisor

Responder, se possível, em formato sim/não/com ajustes, por item:

1. O enquadramento "informação + automação de redação sob responsabilidade do usuário" é defensável para o MVP descrito? Quais ajustes são condição?
2. Cobrar do cidadão por minuta/petição: vedado, arriscado ou lícito em algum formato? Qual?
3. Lead consentido para advogado assinante e remuneração desse fluxo: formato lícito e divulgações necessárias?
4. Copy e disclaimers: o que nunca dizer, o que sempre dizer, e onde (triagem, minuta, kit, acompanhamento)?
5. Decisões do usuário e registros: a lista e o registro por hash/data bastam como prova de que a escolha foi dele?
6. Recusa e encaminhamento: em quais casos devemos recusar a minuta e só encaminhar?
7. LGPD: bases legais, consentimento de lead, retenção/exclusão, subprocessadores e dados de terceiros/sensíveis — o que fechar antes do piloto?
8. Guia assistido de protocolo: limites atuais e condições para qualquer automação futura junto ao tribunal?
9. Termos de uso e política de privacidade do módulo: cláusulas indispensáveis (responsabilidade pelo conteúdo, ausência de garantia, IA pode errar, foro, cancelamento/exclusão)?
10. Há necessidade de advogado responsável formal pelo conteúdo informacional (lista de artigos, roteiros, explicações) e de revisão periódica registrada?
11. Piloto fechado com poucos usuários antes de abrir: reduz exposição? Com quais critérios de entrada e auditoria?
12. O que, na opinião do revisor, é o maior risco residual mesmo com todos os ajustes — e ele recomenda lançar, lançar menor ou não lançar?

---

**Entrega esperada do revisor:** respostas por pergunta com fundamento, lista de ajustes obrigatórios × recomendados, e validação (ou correção) dos textos de disclaimer, consentimento e termos antes do piloto. Este documento e a especificação técnica (`nexjud-pequenas-causas-especificacao.md`) são a base da revisão; nenhum dos dois é parecer.
