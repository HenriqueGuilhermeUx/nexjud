# Pequenas Causas (Seu Direito + NexJud) — Especificação técnica do MVP

**Data:** 14/12/2026 · **Status:** especificação para implementação nossa, do zero. Nenhum código, prompt, texto, schema ou dado do repo AGPL Processa Já entra neste módulo — só conceitos e salvaguardas, reimplementados por nós.
**Âncora de linguagem:** falar do **seu processo** e do Juizado onde ele vai tramitar. Nunca promessa de resultado, percentual de chance ou valor "que costuma ganhar". Número só com julgados e link oficial.

---

## 1. Princípios de arquitetura (não negociáveis)

1. **Regra em código, conversa no modelo.** Triagem, teto, foro, validação e conferência são funções determinísticas testáveis. O modelo conduz a entrevista e redige trechos cercados; nunca decide elegibilidade nem inventa dado.
2. **Pacote do caso é o contrato único.** Entrevista, jurisprudência, petição, kit de protocolo e acompanhamento leem/escrevem o mesmo pacote versionado. Nada de dado solto em prompt.
3. **Humano nos pontos irreversíveis por construção.** Login, senha, 2FA, certificado e clique final de protocolo estão fora do alcance do sistema (ver §7).
4. **Falha fechada.** Fonte oficial indisponível, validador reprovou, hash divergiu → para e explica; nunca "segue com o que tem de memória".
5. **Dado operacional com fonte, data de verificação e validade.** Salário mínimo, sistema por comarca, limites de anexo, endereço de unidade: cada item carrega `fonte_url`, `verificado_em`, `valido_ate`. Vencido = alerta e reverificação, não uso silencioso.

## 2. Schema do pacote do caso

Documento JSON versionado (`schema_version: "1.0.0"`, semver: mudança incompatível sobe major e exige migração explícita; pacote antigo continua legível). Tipos abaixo são o contrato; validação por schema + regras de negócio (§5).

```
pacote_caso
  id: uuid
  schema_version: string            # ex. "1.0.0"
  porta: enum(seu_direito, nexjud)  # §7
  fase: enum(triagem, entrevista, fundamento, redacao,
             aguardando_aprovacao, aprovado, entregue,
             protocolado_informado, encerrado, encaminhado)
  criado_em / atualizado_em: datetime ISO-8601
  tipo_caso: enum(compra_nao_entregue_defeito,
                  cobranca_indevida_negativacao,
                  voo, servico_nao_prestado, fora_do_mvp)
  tribunal: { sigla, sistema: enum(eproc, esaj, pje, projudi, outro),
              comarca, foro_juizado, fonte_url, verificado_em }
  triagem: {
    resultado: enum(cabe_sem_advogado, cabe_com_advogado,
                    cabe_com_renuncia, nao_cabe, falta_info),
    motivo_codigo: string,           # código estável, texto simples derivado
    salario_minimo_centavos: int, salario_minimo_fonte_url: url,
    salario_minimo_consultado_em: datetime,
    teto_sem_advogado_centavos: int, # 20 SM
    teto_jec_centavos: int,          # 40 SM
    valor_pretendido_centavos: int,
    renuncia: { optou: bool, valor_renunciado_centavos: int,
                confirmado_em: datetime|null },
    foro_sugerido: { comarca, fundamento_codigo, alerta_comarca_vizinha: bool },
    perguntas_pendentes: [string]    # só quando falta_info
  }
  autor: { tipo: enum(pessoa_fisica, mei, me, epp),
           nome, cpf_ou_cnpj, rg?, estado_civil?, profissao?,
           endereco: {logradouro, numero, bairro, cidade, uf, cep},
           email, telefone }
  reus: [ { nome, cpf_ou_cnpj?, tipo: enum(pessoa_fisica, pessoa_juridica,
             ente_publico_estadual_municipal, ente_publico_federal,
             massa_falida, insolvente, incapaz, preso),
            endereco_citacao: {...}|null } ]   # ≥1
  fatos: [ { id: "F1", data: date|null, data_aproximada: bool,
             texto_curto, prova_ids: ["P1", ...] } ]  # ordem cronológica
  provas: [ { id: "P1", arquivo_ref, sha256, mime, paginas: int,
              descricao_usuario, conferida: bool,
              divergencia_detectada: string|null } ]
  pedidos: [ { id: "D1", tipo: enum(restituicao, danos_materiais,
               danos_morais, obrigacao_fazer, declaratoria,
               tutela_urgencia),
               descricao, valor_centavos: int|null,  # null só p/ não-monetário
               fato_ids: [...], prova_ids: [...] } ]
  valor_da_causa_centavos: int       # = soma dos pedidos monetários (regra §5)
  decisoes_do_usuario: {             # nunca preenchidas pelo modelo
    pedidos_confirmados_em, valor_danos_morais_centavos: int|null,
    justica_gratuita: bool|null, juizo_100_digital: bool|null,
    sigilo_condicao_saude: bool|null }
  jurisprudencia: { buscas: [...], citacoes: [...] }   # §5.1 e §6
  peticao: { versao: int, pdf_ref, sha256, gerada_em,
             aprovacao: { aprovada_por: enum(cidadao, advogado),
                          aprovada_em: datetime, hash_aprovado: string } | null }
  protocolo: { numero_processo: string|null,  # só informado pelo usuário/advogado
               informado_em: datetime|null, comprovante_ref: string|null }
  consentimentos: [ { finalidade: enum(uso_servico, lead_advogado,
                        acompanhamento, comunicacoes),
                      texto_versao: string, texto_hash: string,
                      aceito_em: datetime, canal: string,
                      revogado_em: datetime|null } ]
  auditoria: [ { em: datetime, ator: enum(sistema, modelo, cidadao, advogado),
                 evento, detalhe_codigo } ]  # sem dado pessoal em log livre
```

Regras do schema: valores monetários sempre em centavos (int), nunca float; datas ISO; ids estáveis dentro do pacote (`F*`, `P*`, `D*`); campo desconhecido é rejeitado (não ignorado); gravação incremental a cada bloco da entrevista (retomável).

## 3. Regras de triagem JEC (determinísticas, Lei 9.099/1995)

Ordem: parar no primeiro impedimento, motivo em uma frase simples + encaminhamento. Triagem **sem pedir nome/CPF/documento** (minimização, §6).

**Valor** (salário mínimo consultado na hora em fonte oficial; se a fonte falha, não usar valor de memória — pedir conferência oficial e registrar que foi informado pelo usuário):
- **Até 20 SM:** cabe sem advogado (facultativo).
- **20–40 SM:** cabe no JEC **com advogado**; sem advogado, só com **renúncia expressa ao excedente** — pergunta explícita, aviso de irreversibilidade, alerta reforçado se o valor original passar do dobro do teto sem advogado. Sem renúncia e sem advogado → encaminhar (porta NexJud/Defensoria).
- **Acima de 40 SM:** fora do JEC → Justiça Comum, com encaminhamento. Renúncia até 40 SM é decisão do usuário, nunca sugerida como padrão.

**Matérias excluídas do JEC:** trabalhista, família, alimentos, estado/capacidade das pessoas, fiscal/tributária, falência/recuperação, acidente de trabalho, herança/inventário, direitos indisponíveis e demais hipóteses do art. 3º, §2º, da Lei 9.099/1995. Detectada → `nao_cabe` + caminho (advogado/Defensoria/justiça competente).

**Réus excluídos:** ente público estadual/municipal e suas autarquias/fundações/empresas públicas → JEFAZ (fora do MVP); ente federal → JEF (fora do MVP); massa falida, insolvente civil, preso, incapaz sem representação adequada → fora, com encaminhamento.

**Autor:** pessoa física capaz; MEI/ME/EPP apenas nas hipóteses legais (com documentos da empresa no pacote). Pessoa jurídica comum como autora → fora do JEC.

**Perícia:** caso que exige perícia técnica complexa → fora do MVP/JEC (menor complexidade), encaminhar. Prova documental simples é o padrão dos 4 tipos do MVP (§8).

**Foro:** consumo e reparação de dano → domicílio do autor; regra geral → domicílio do réu; registrar o fundamento (`fundamento_codigo`) e alertar que município pequeno pode pertencer a comarca vizinha — confirmação da comarca é etapa explícita antes da petição.

**Escopo geográfico do MVP:** só comarcas do tribunal piloto (§8). Fora dele → explicação + encaminhamento local, sem gerar petição.

## 4. Redação híbrida

- **Script monta o exato** a partir do pacote: endereçamento ao Juizado, qualificação das partes, nome da ação, pedidos com valores, cláusula de renúncia (se houver), valor da causa por extenso, local/data, rol de documentos (doc. N = prova P na ordem) e tópico de jurisprudência a partir das citações validadas.
- **Modelo escreve só dois trechos estruturados:** fatos (cronológicos, só fatos do pacote, prova citada por id ao fim da frase) e direito (só artigos da lista conferida, §5.2). Partes referidas genericamente ("o autor", "a ré").
- **Proibido no trecho do modelo:** valor, data, nome de parte, número de processo/pedido/protocolo que não esteja no pacote; súmula/enunciado/STJ/STF; linguagem de certeza ou promessa ("certamente", "garantido", "vai ganhar").
- Saída do modelo é arquivo estruturado validado antes de montar o PDF; PDF só nasce de pacote + trechos aprovados pelo validador.

## 5. Validadores anti-invenção (recusa, não aviso)

### 5.1 Jurisprudência
- Só entra decisão vinda de **busca registrada** no pacote (`jurisprudencia.buscas[]`: fonte, termos, data/hora, resultados devolvidos). Decisão achada fora do registro **não entra**, mesmo que real.
- Cada citação (`citacoes[]`) exige: número do processo, órgão julgador, data de julgamento e foro **idênticos** ao resultado oficial; **trecho da ementa literal** (comparação normalizada de espaços/caixa); **link oficial** que abre o inteiro teor; pedido(s) do caso relacionado(s); sem duplicata. Meta 0–3 citações; **zero citação é resultado válido** e preferível a citação fraca.
- Seleção: mesma situação fática (não basta o tema), favorável lendo a ementa até o fim, preferência por Turma Recursal do tribunal do caso, conferência do inteiro teor — se o acórdão contradiz a ementa, descarta.
- **Sinal contrário é mostrado:** se a busca registrada traz muitas decisões negando o pedido, o cidadão vê a contagem com links, em linguagem simples. Manter ou mudar o pedido é decisão dele. Contagem só a partir de julgados registrados, sempre com link — nunca percentual de êxito.
- Falha da fonte: segue sem citação, motivo registrado. Limites de uso da fonte pública: janela temporal definida, teto de consultas novas por caso, cache, pausa entre consultas (valores em configuração por tribunal).

### 5.2 Lei
- Só artigo de **lista conferida nossa**, por tema, cada item com texto/resumo revisado e **link para fonte oficial** (Planalto/tribunal). Formato de citação padronizado e verificável por regex.
- Resumo não é texto da lei: não citar entre aspas o que não foi conferido no texto oficial.
- Súmula/enunciado/tribunal superior só se um dia entrarem na lista conferida com fonte oficial — no MVP, fora.

### 5.3 Conferência final da petição (contra o pacote)
Recusa a geração/entrega se encontrar: valor em R$ fora do pacote; data fora de fatos/citações/data da petição (inclui mês-ano e dia-mês parciais e datas impossíveis); número de processo fora das citações validadas; artigo fora da lista ou fora do formato; CPF/CNPJ ou empresa que não é parte; número longo (protocolo, pedido, reserva) ausente do pacote; padrão de promessa de resultado; seção obrigatória faltando; marcador não preenchido; divergência entre PDF e metadados (hash). Avisos não bloqueantes: fato relevante sem data no texto, prova não citada — viram pendência visível, não silêncio.

### 5.4 Validação do pacote
Schema + regras: toda prova citada existe e o arquivo confere (hash, PDF legível); fato relevante sem prova vira pendência explícita; soma dos pedidos monetários = valor da causa; teto/renúncia coerentes com a triagem; CPF/CNPJ/CEP com dígito verificador válido; documentos pessoais (e da empresa, se MEI/ME/EPP) presentes; endereço de citação do réu preenchido ou pendência assumida. Saída separada em erros / perguntas / documentos faltantes / avisos, com checklist em linguagem simples.

## 6. Aprovação por hash, registro de fontes e LGPD

**Aprovação vinculada ao artefato.** O aprovador lê o PDF inteiro e aprova de forma inequívoca; gravamos `sha256` do PDF aprovado, quem aprovou e quando. Qualquer regeneração com conteúdo diverso derruba a aprovação e exige nova leitura/aprovação. A entrega (kit ou envio ao advogado) só usa o PDF cujo hash bate com o aprovado.

**Registro de fontes.** Toda afirmação externa do pacote carrega origem: salário mínimo, sistema/comarca, jurisprudência, artigo de lei, endereço/horário de unidade — com URL oficial, data de consulta e validade. Sem registro, a afirmação não entra na petição nem na orientação.

**LGPD.**
- **Consentimento registrado:** finalidade, texto integral versionado (`texto_versao` + hash do texto), data/hora, canal; revogação registrada e efetivada. Consentimento de uso do serviço ≠ consentimento de lead (finalidades separadas, aceites separados).
- **Minimização:** triagem sem identificação; identificação só quando necessária à petição; ao modelo vai o recorte necessário, nunca o pacote inteiro por padrão; prova com dado de terceiro tratada como sensível.
- **Retenção e exclusão:** prazos por fase definidos em política (a fechar na revisão jurídica — ver documento OAB/LGPD); exclusão a pedido do titular com registro; pacote de triagem que não vira caso expira curto.
- **Segurança:** criptografia em trânsito e em repouso, acesso por papel (cidadão vê o seu; advogado vê o que o cliente dele compartilhou), trilha de acesso, nada de dado pessoal em log/analytics.
- **Lead consentido:** compartilhamento com advogado só com consentimento específico, mínimo necessário (resumo do caso antes do pacote completo), destinatário identificado ao cidadão.

## 7. As duas portas

**Porta Seu Direito (cidadão, até 20 SM ou com renúncia):** triagem → entrevista → fundamento com fonte → petição PDF aprovada por ele → **kit de saída**: PDF final, documentos na ordem, checklist e orientação de protocolo (balcão/atendimento do Juizado ou online, se ele tiver certificado). **A decisão de protocolar é do cidadão.** Nós não pedimos nem tocamos login, senha, 2FA ou certificado dele, e não clicamos por ele em sistema de tribunal. Depois, se ele informar o número do seu processo, ligamos o acompanhamento NexJud (DJEN, alerta de decisão, lembrete de audiência) e a oferta de advogado para acordo/audiência/recurso — recurso exige advogado e isso é dito desde a triagem.

**Porta NexJud (advogado assinante):** o cliente do advogado preenche a entrevista por link gerado pelo escritório; o pacote chega organizado ao advogado, que **revisa, edita, aprova (hash) e assina/protocola** como responsável. Ao lado do caso, o **placar da vara por tese**: contagens de decisões reais da vara/Juizado e da Turma Recursal por pedido/tese, cada número com julgados e link oficial — contexto para a decisão do advogado, nunca promessa ao cliente. Casos de 20–40 SM, acima de 40, matéria/réu excluído ou com perícia que chegam pela porta do cidadão viram, com consentimento, lead para esta porta (sem esconder Defensoria/Juizado).

## 8. Tribunal piloto: TJSP

**Por quê:** maior volume de JEC do país e onde a base NexJud já é mais forte; JEC paulista já roda no **eproc** — o TJSP concluiu o primeiro ciclo de implantação abrangendo JEC, Colégio Recursal e Cejuscs de todo o estado; cidadão sem advogado até **20 SM** é caminho oficial documentado; e há **fonte oficial de jurisprudência das Turmas Recursais** (consulta do Colégio Recursal e, no eproc, origem "Colégio Recursal") para o registro de origem do §5.1.

**O gargalo honesto:** protocolar **online** exige **certificado digital ICP-Brasil (A1 ou A3) em nome do autor** — conta gov.br não substitui. Por isso o MVP entrega valor completo sem certificado (kit + balcão/atendimento) e trata o online como caminho de quem já tem certificado. Confirmar, por comarca, sistema vigente (eproc × SAJ residual) como dado versionado com fonte e validade — nunca por memória do modelo.

**Fontes oficiais consultadas em 14/12/2026:**
- Peticionamento JEC (cidadão até 20 SM, certificado, renúncia, causas fora da competência): http://www.tjsp.jus.br/peticionamentoJEC e https://www.tjsp.jus.br/PeticionamentoJEC/PeticionamentoJEC/InformacoesGerais
- Peticionamento eletrônico do cidadão com certificado A1/A3 ICP-Brasil: https://www.tjsp.jus.br/Noticias/Noticia?codigoNoticia=50867
- Comunicado Conjunto nº 45/2023 (liberação do peticionamento de pessoa física sem advogado, JEC até 20 SM, mediante certificado): https://esaj.tjsp.jus.br/gecon/legislacao/find/208206
- eproc no JEC/Colégio Recursal/Cejuscs em todo o estado: https://www.tjsp.jus.br/Noticias/Noticia?codigoNoticia=108488
- Consulta de jurisprudência do eproc com origem Colégio Recursal: https://www.tjsp.jus.br/Noticias/Noticia?codigoNoticia=111180
- Consulta de jurisprudência com acórdãos do Colégio Recursal: https://cjo.tjsp.jus.br/

## 9. Tipos de caso do MVP (consumo)

Roteiro de entrevista, pedidos típicos e provas por tipo. Pedido e valor são sempre decisão do usuário; o roteiro explica cada pedido em uma frase e não sugere valor de dano moral.

1. **Compra não entregue / produto com defeito** — pedidos típicos: restituição do valor pago, danos materiais (frete, conserto), obrigação de fazer (entrega/troca), danos morais (decisão do usuário). Provas: nota fiscal/comprovante, confirmação do pedido, rastreio, fotos do defeito, protocolos de atendimento, tentativa de solução (Procon/consumidor.gov.br, se houver).
2. **Cobrança indevida / negativação** — pedidos: declaratória de inexistência do débito, restituição (em dobro quando couber, conforme lista conferida), obrigação de fazer (retirada da negativação, com tutela de urgência quando cabível), danos morais. Provas: fatura/boleto cobrado, extrato, comprovante de pagamento (se pagou), consulta ao cadastro de negativação, protocolos.
3. **Voo (atraso/cancelamento/overbooking)** — pedidos: reembolso ou reacomodação já não obtida, danos materiais (hospedagem, alimentação, transporte), danos morais. Provas: bilhete/reserva, cartões de embarque, comunicações da companhia, comprovantes de gasto, declaração de atraso quando obtida. Fundamento inclui a norma da ANAC apenas se estiver na lista conferida com fonte oficial.
4. **Serviço não prestado** (contratado e não executado, assinatura/plano não cancelado com cobrança) — pedidos: restituição, obrigação de fazer (cancelamento/execução), danos materiais, danos morais. Provas: contrato/proposta, comprovantes de pagamento, mensagens com o prestador, pedido de cancelamento e protocolos.

Fora desses roteiros no MVP: qualquer outro tema cai em triagem + encaminhamento, sem petição gerada.

## 10. Fora do MVP

- **Automação de protocolo** em sistema de tribunal (preencher/clicar na sessão do cidadão) — fase posterior, por tribunal, só após verificação de termos e revisão jurídica. No MVP: kit + orientação passo a passo; o cidadão protocola.
- JEFAZ e JEF; outros tribunais/estados; recurso (exige advogado — encaminhamento); execução/cumprimento de sentença; perícia complexa; cobrança do cidadão por petição (ver documento OAB/LGPD); súmula/enunciado/tribunal superior fora da lista conferida; qualquer percentual de êxito ou valor sugerido de indenização.

## 11. Critérios de aceite do MVP

Testes determinísticos de triagem (fronteiras 20/40 SM, renúncia, matéria/réu excluído, foro), de validação do pacote e de recusa da petição (valor/data/parte/número/promessa fora do pacote; citação fora do registro; trecho não literal; artigo fora da lista); aprovação cai ao regenerar; kit só sai com hash aprovado; auditoria por amostragem com zero citação inventada; métricas do piloto: triagens concluídas, pacotes prontos, PDFs aprovados, protocolos informados pelo cidadão, leads consentidos.
