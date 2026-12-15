/**
 * Lógica pura do módulo Pequenas Causas (piloto TJSP — Juizado Especial Cível).
 *
 * Sem dependências de React Native: pode ser testada em Node puro.
 * Regras de triagem (Lei nº 9.099/95, art. 3º e art. 9º, em linguagem simples):
 *  - até 20 salários mínimos: a pessoa pode ir ao Juizado sem advogado;
 *  - acima de 20 e até 40 salários mínimos: precisa de advogado;
 *  - acima de 40 salários mínimos, ou caso que precisa de perícia / é complexo:
 *    não cabe neste caminho simples — encaminhar (advogado, Defensoria, Juizado).
 *
 * O salário mínimo NÃO é chutado aqui: quem usa informa o valor confirmado
 * em fonte oficial. Sem isso, a triagem responde "falta informação".
 */

export type TipoCaso = 'compra' | 'cobranca' | 'voo' | 'servico';

export type StatusTriagem =
  | 'cabe'
  | 'cabe_com_advogado'
  | 'nao_cabe'
  | 'falta_informacao';

export interface CasoPequenasCausas {
  tipo: TipoCaso | '';
  nomeAutor: string;
  documentoAutor?: string;
  cidadeAutor?: string;
  nomeOutraParte: string;
  documentoOutraParte?: string;
  enderecoOutraParte?: string;
  /** Fatos contados pela própria pessoa, com as palavras dela. */
  fatos: string;
  /** Data principal do fato, formato dd/mm/aaaa. */
  dataFato: string;
  /** Valor pago ou cobrado, em centavos. null = ainda não informado. */
  valorPagoCentavos: number | null;
  /**
   * Indenização que a própria pessoa decidiu pedir, em centavos.
   * null = não pede indenização. O app nunca sugere um número.
   */
  indenizacaoCentavos: number | null;
  /** Salário mínimo vigente em centavos, confirmado em fonte oficial. */
  salarioMinimoCentavos: number | null;
  salarioMinimoConfirmadoFonteOficial: boolean;
  fonteSalarioMinimo?: string;
  precisaPericia: boolean;
  casoComplexo: boolean;
}

export interface ResultadoTriagem {
  status: StatusTriagem;
  titulo: string;
  motivos: string[];
  totalCentavos: number | null;
  tetoSemAdvogadoCentavos: number | null;
  tetoComAdvogadoCentavos: number | null;
}

export interface ResultadoConferencia {
  ok: boolean;
  problemas: string[];
}

export const ROTULOS_TIPO: Record<TipoCaso, string> = {
  compra: 'Compra não entregue ou com defeito',
  cobranca: 'Cobrança indevida ou nome negativado',
  voo: 'Problema com voo',
  servico: 'Serviço pago e não prestado',
};

export function rotuloTipo(tipo: TipoCaso | ''): string {
  return tipo === '' ? 'Tipo não informado' : ROTULOS_TIPO[tipo];
}

/**
 * Converte texto de valor em reais para centavos (inteiro).
 * Aceita: "1234", "1234,56", "1.234,56", "R$ 1.234,56", "1234.56", "1.234".
 * Recusa: vazio, letras, negativo, mais de 2 casas decimais.
 */
export function parseValorParaCentavos(texto: string): number | null {
  if (typeof texto !== 'string') return null;
  const limpo = texto.replace(/R\$/gi, '').replace(/\s+/g, '').trim();
  if (limpo === '' || limpo.startsWith('-') || limpo.startsWith('+')) return null;
  if (!/^[\d.,]+$/.test(limpo)) return null;

  let inteiro: string;
  let decimais: string;

  if (limpo.includes(',')) {
    const partes = limpo.split(',');
    if (partes.length !== 2) return null;
    const [parteInteira, parteDecimal] = partes;
    if (!/^\d{1,2}$/.test(parteDecimal)) return null;
    if (!/^\d+$/.test(parteInteira) && !/^\d{1,3}(\.\d{3})+$/.test(parteInteira)) {
      return null;
    }
    inteiro = parteInteira.replace(/\./g, '');
    decimais = parteDecimal.padEnd(2, '0');
  } else if (limpo.includes('.')) {
    if (/^\d{1,3}(\.\d{3})+$/.test(limpo)) {
      // "1.234" = mil duzentos e trinta e quatro reais (ponto de milhar).
      inteiro = limpo.replace(/\./g, '');
      decimais = '00';
    } else {
      const partes = limpo.split('.');
      if (partes.length !== 2) return null;
      const [parteInteira, parteDecimal] = partes;
      if (!/^\d+$/.test(parteInteira) || !/^\d{1,2}$/.test(parteDecimal)) return null;
      inteiro = parteInteira;
      decimais = parteDecimal.padEnd(2, '0');
    }
  } else {
    if (!/^\d+$/.test(limpo)) return null;
    inteiro = limpo;
    decimais = '00';
  }

  const centavos = Number(inteiro) * 100 + Number(decimais);
  if (!Number.isSafeInteger(centavos) || centavos < 0) return null;
  return centavos;
}

/** Formata centavos como "R$ 1.234,56". */
export function formatarCentavos(centavos: number): string {
  const sinal = centavos < 0 ? '-' : '';
  const absoluto = Math.abs(Math.round(centavos));
  const reais = Math.floor(absoluto / 100);
  const cents = absoluto % 100;
  const reaisFormatados = String(reais).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sinal}R$ ${reaisFormatados},${String(cents).padStart(2, '0')}`;
}

/** Valida data real no formato dd/mm/aaaa (inclui ano bissexto). */
export function validarDataBR(texto: string): boolean {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texto.trim());
  if (!m) return false;
  const dia = Number(m[1]);
  const mes = Number(m[2]);
  const ano = Number(m[3]);
  if (ano < 1900 || ano > 2100 || mes < 1 || mes > 12 || dia < 1) return false;
  const bissexto = (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
  const diasNoMes = [31, bissexto ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return dia <= diasNoMes[mes - 1];
}

function totalDoCaso(caso: CasoPequenasCausas): number | null {
  if (caso.valorPagoCentavos === null) return null;
  return caso.valorPagoCentavos + (caso.indenizacaoCentavos ?? 0);
}

function camposFaltantes(caso: CasoPequenasCausas): string[] {
  const faltas: string[] = [];
  if (caso.tipo === '') faltas.push('Escolha o tipo do problema.');
  if (caso.nomeAutor.trim().length < 3) faltas.push('Informe o seu nome completo.');
  if (caso.nomeOutraParte.trim().length < 2) {
    faltas.push('Informe o nome da empresa ou pessoa do outro lado.');
  }
  if (caso.fatos.trim().length < 20) {
    faltas.push('Conte os fatos com mais detalhe: o que aconteceu, quando e o que você tentou resolver.');
  }
  if (!validarDataBR(caso.dataFato)) {
    faltas.push('Informe a data principal do fato no formato dia/mês/ano (ex.: 10/01/2026).');
  }
  if (caso.valorPagoCentavos === null || caso.valorPagoCentavos < 0) {
    faltas.push('Informe o valor pago ou cobrado.');
  }
  if (caso.indenizacaoCentavos !== null && caso.indenizacaoCentavos < 0) {
    faltas.push('O valor de indenização não pode ser negativo.');
  }
  const total = totalDoCaso(caso);
  if (total !== null && total <= 0) {
    faltas.push('O valor total do pedido precisa ser maior que zero.');
  }
  if (
    caso.salarioMinimoCentavos === null ||
    caso.salarioMinimoCentavos <= 0 ||
    !caso.salarioMinimoConfirmadoFonteOficial ||
    (caso.fonteSalarioMinimo ?? '').trim().length < 4
  ) {
    faltas.push(
      'Confirme o salário mínimo vigente em fonte oficial (gov.br) e informe o valor e a fonte. Sem isso não dá para calcular o teto do Juizado.',
    );
  }
  return faltas;
}

/** Triagem determinística e local: mesmo caso, mesma resposta. Sem IA aqui. */
export function triarCaso(caso: CasoPequenasCausas): ResultadoTriagem {
  const salario = caso.salarioMinimoCentavos;
  const tetoSemAdvogado = salario !== null && salario > 0 ? salario * 20 : null;
  const tetoComAdvogado = salario !== null && salario > 0 ? salario * 40 : null;
  const total = totalDoCaso(caso);

  const faltas = camposFaltantes(caso);
  if (faltas.length > 0) {
    return {
      status: 'falta_informacao',
      titulo: 'Falta informação para concluir a triagem',
      motivos: faltas,
      totalCentavos: total,
      tetoSemAdvogadoCentavos: tetoSemAdvogado,
      tetoComAdvogadoCentavos: tetoComAdvogado,
    };
  }

  // Daqui em diante os campos obrigatórios existem (total e tetos não são null).
  const totalOk = total as number;
  const tetoSemOk = tetoSemAdvogado as number;
  const tetoComOk = tetoComAdvogado as number;

  if (caso.precisaPericia || caso.casoComplexo) {
    const motivos: string[] = [];
    if (caso.precisaPericia) {
      motivos.push(
        'O caso parece precisar de perícia (exame técnico). O Juizado Especial não é o caminho simples para isso.',
      );
    }
    if (caso.casoComplexo) {
      motivos.push(
        'O caso parece complexo (muitas partes, discussão técnica ou prova difícil). Ele pede análise de um profissional.',
      );
    }
    motivos.push(
      'Você pode procurar um advogado, a Defensoria Pública ou o próprio Juizado para confirmar o melhor caminho. Nada aqui esconde essas opções.',
    );
    return {
      status: 'nao_cabe',
      titulo: 'Não cabe neste caminho simples',
      motivos,
      totalCentavos: totalOk,
      tetoSemAdvogadoCentavos: tetoSemOk,
      tetoComAdvogadoCentavos: tetoComOk,
    };
  }

  if (totalOk <= tetoSemOk) {
    return {
      status: 'cabe',
      titulo: 'Cabe no Juizado Especial, sem precisar de advogado',
      motivos: [
        `O total do pedido (${formatarCentavos(totalOk)}) está dentro do limite de 20 salários mínimos (${formatarCentavos(tetoSemOk)}), calculado com o salário mínimo que você confirmou em fonte oficial.`,
        'Isso não é promessa de resultado: quem decide é o juiz, depois de ouvir os dois lados e ver as provas.',
      ],
      totalCentavos: totalOk,
      tetoSemAdvogadoCentavos: tetoSemOk,
      tetoComAdvogadoCentavos: tetoComOk,
    };
  }

  if (totalOk <= tetoComOk) {
    return {
      status: 'cabe_com_advogado',
      titulo: 'Cabe no Juizado Especial, mas com advogado',
      motivos: [
        `O total do pedido (${formatarCentavos(totalOk)}) passou de 20 salários mínimos (${formatarCentavos(tetoSemOk)}) e está dentro de 40 (${formatarCentavos(tetoComOk)}). Nessa faixa, a lei exige advogado no Juizado.`,
        'Você pode procurar um advogado (inclusive, se quiser e consentir, um advogado parceiro NexJud) ou a Defensoria Pública, se não puder pagar.',
      ],
      totalCentavos: totalOk,
      tetoSemAdvogadoCentavos: tetoSemOk,
      tetoComAdvogadoCentavos: tetoComOk,
    };
  }

  return {
    status: 'nao_cabe',
    titulo: 'Acima do teto do Juizado Especial',
    motivos: [
      `O total do pedido (${formatarCentavos(totalOk)}) passou de 40 salários mínimos (${formatarCentavos(tetoComOk)}), que é o teto do Juizado Especial Cível.`,
      'O caminho passa a ser a Justiça comum, com advogado. Se não puder pagar, procure a Defensoria Pública. Reduzir o pedido só para caber é uma decisão sua, com consequência: em regra, o que passar do teto é renunciado — confirme isso com um profissional antes.',
    ],
    totalCentavos: totalOk,
    tetoSemAdvogadoCentavos: tetoSemOk,
    tetoComAdvogadoCentavos: tetoComOk,
  };
}

/** Checklist de provas por tipo de caso. Marcar não prova nada: é organização. */
export function checklistProvas(tipo: TipoCaso | ''): string[] {
  const comuns = [
    'Seu documento de identidade e CPF',
    'Comprovante de residência',
    'Prints ou cópias das conversas com a empresa (com data visível)',
    'Números de protocolo de reclamação, se você já reclamou',
    'Prova de que você tentou resolver antes (e-mail, chat, ligação anotada)',
  ];
  const porTipo: Record<TipoCaso, string[]> = {
    compra: [
      'Nota fiscal ou comprovante da compra',
      'Comprovante de pagamento (Pix, cartão ou boleto)',
      'Anúncio ou página do produto, com preço e prazo prometido',
      'Fotos ou vídeo do defeito, se o produto chegou com problema',
      'Rastreio da entrega, se existir',
    ],
    cobranca: [
      'Boleto, fatura ou extrato com a cobrança que você não reconhece',
      'Comprovante de pagamento, se você já tinha pago',
      'Consulta mostrando a negativação (SPC/Serasa), com data',
      'Contrato ou proposta que mostra o valor combinado, se existir',
    ],
    voo: [
      'Bilhete ou reserva com código localizador',
      'Cartão de embarque, se você chegou a embarcar',
      'Aviso de atraso ou cancelamento da companhia',
      'Notas de gastos extras (hotel, comida, transporte), se teve',
      'Resposta da companhia sobre reembolso ou remarcação, se houve',
    ],
    servico: [
      'Contrato, orçamento ou proposta do serviço',
      'Comprovante de pagamento (Pix, cartão ou boleto)',
      'Mensagens combinando prazo e o que seria entregue',
      'Fotos do serviço não feito ou mal feito, se for o caso',
    ],
  };
  if (tipo === '') return comuns;
  return [...porTipo[tipo], ...comuns];
}

/**
 * Monta o documento (rascunho de petição) só com dados informados pela pessoa.
 * Não inventa valor, data nem citação. Lança erro se faltar campo essencial.
 */
export function montarDocumento(caso: CasoPequenasCausas): string {
  const essenciais: string[] = [];
  if (caso.tipo === '') essenciais.push('tipo do problema');
  if (caso.nomeAutor.trim().length < 3) essenciais.push('seu nome completo');
  if (caso.nomeOutraParte.trim().length < 2) essenciais.push('nome da outra parte');
  if (caso.fatos.trim().length < 20) essenciais.push('descrição dos fatos');
  if (!validarDataBR(caso.dataFato)) essenciais.push('data do fato (dia/mês/ano)');
  if (caso.valorPagoCentavos === null || caso.valorPagoCentavos < 0) {
    essenciais.push('valor pago ou cobrado');
  }
  if (essenciais.length > 0) {
    throw new Error(`Falta preencher: ${essenciais.join(', ')}.`);
  }

  const valorPago = caso.valorPagoCentavos as number;
  const total = totalDoCaso(caso) as number;
  const linhas: string[] = [];

  linhas.push('PETIÇÃO INICIAL — JUIZADO ESPECIAL CÍVEL');
  linhas.push('(rascunho organizado pelo próprio cidadão — confira tudo antes de protocolar)');
  linhas.push('');
  linhas.push(
    'Excelentíssimo(a) Senhor(a) Juiz(a) de Direito do Juizado Especial Cível de [cidade/comarca — conferir no site do TJSP]',
  );
  linhas.push('');
  linhas.push('AUTOR(A)');
  linhas.push(`Nome: ${caso.nomeAutor.trim()}`);
  if ((caso.documentoAutor ?? '').trim() !== '') {
    linhas.push(`Documento: ${(caso.documentoAutor as string).trim()}`);
  } else {
    linhas.push('Documento: [preencher CPF/RG]');
  }
  if ((caso.cidadeAutor ?? '').trim() !== '') {
    linhas.push(`Cidade: ${(caso.cidadeAutor as string).trim()}`);
  }
  linhas.push('Endereço e telefone/e-mail para contato: [preencher]');
  linhas.push('');
  linhas.push('RÉU/RÉ (outra parte)');
  linhas.push(`Nome: ${caso.nomeOutraParte.trim()}`);
  if ((caso.documentoOutraParte ?? '').trim() !== '') {
    linhas.push(`Documento (CNPJ/CPF): ${(caso.documentoOutraParte as string).trim()}`);
  } else {
    linhas.push('Documento (CNPJ/CPF): [preencher, se souber]');
  }
  if ((caso.enderecoOutraParte ?? '').trim() !== '') {
    linhas.push(`Endereço: ${(caso.enderecoOutraParte as string).trim()}`);
  } else {
    linhas.push('Endereço: [preencher, se souber]');
  }
  linhas.push('');
  linhas.push('DOS FATOS');
  linhas.push(`Tipo do problema: ${rotuloTipo(caso.tipo)}.`);
  linhas.push(`Data principal do fato: ${caso.dataFato.trim()}.`);
  linhas.push(caso.fatos.trim());
  linhas.push(`Valor pago ou cobrado: ${formatarCentavos(valorPago)}.`);
  linhas.push('');
  linhas.push('DO PEDIDO');
  linhas.push(
    'Com fundamento na Lei nº 9.099/95, que regula os Juizados Especiais, peço:',
  );
  linhas.push('1. a citação da outra parte para responder e comparecer à audiência;');
  linhas.push(
    `2. a condenação da outra parte ao pagamento de ${formatarCentavos(valorPago)}, referente ao valor pago ou cobrado, com correção e juros conforme a lei;`,
  );
  let numeroPedido = 3;
  if (caso.indenizacaoCentavos !== null && caso.indenizacaoCentavos > 0) {
    linhas.push(
      `${numeroPedido}. a condenação da outra parte ao pagamento de indenização de ${formatarCentavos(caso.indenizacaoCentavos)}, valor que eu, autor(a), decidi pedir pelos transtornos sofridos;`,
    );
    numeroPedido += 1;
  }
  linhas.push(`${numeroPedido}. a produção das provas que junto a esta petição.`);
  linhas.push('');
  linhas.push(`Valor total do pedido: ${formatarCentavos(total)}.`);
  linhas.push('');
  linhas.push(
    'Declaro que as informações acima são verdadeiras, conforme os documentos que junto. Sei que quem decide é o juiz e que não há promessa de resultado.',
  );
  linhas.push('');
  linhas.push('Local e data: ____________________, ______ de __________________ de __________.');
  linhas.push('');
  linhas.push(`Assinatura: ${caso.nomeAutor.trim()}`);
  linhas.push('');
  linhas.push(
    'Observação: este rascunho foi organizado com ajuda do app Seu Direito by NexJud, a partir das informações prestadas pelo(a) autor(a). A decisão de protocolar é do(a) autor(a).',
  );

  return linhas.join('\n');
}

/**
 * Conferência anti-invenção: recusa documento com valor, data ou citação
 * que não esteja no caso informado. É uma trava de segurança, não revisão jurídica.
 */
export function conferirDocumento(
  documento: string,
  caso: CasoPequenasCausas,
): ResultadoConferencia {
  const problemas: string[] = [];

  // Valores monetários: só os do caso (pago, indenização, total, salário e tetos).
  const valoresPermitidos = new Set<number>();
  if (caso.valorPagoCentavos !== null) valoresPermitidos.add(caso.valorPagoCentavos);
  if (caso.indenizacaoCentavos !== null) valoresPermitidos.add(caso.indenizacaoCentavos);
  const total = totalDoCaso(caso);
  if (total !== null) valoresPermitidos.add(total);
  if (caso.salarioMinimoCentavos !== null && caso.salarioMinimoCentavos > 0) {
    valoresPermitidos.add(caso.salarioMinimoCentavos);
    valoresPermitidos.add(caso.salarioMinimoCentavos * 20);
    valoresPermitidos.add(caso.salarioMinimoCentavos * 40);
  }
  const valoresNoDocumento = documento.match(/R\$\s*[\d.]+,\d{2}/g) ?? [];
  for (const trecho of valoresNoDocumento) {
    const centavos = parseValorParaCentavos(trecho);
    if (centavos === null || !valoresPermitidos.has(centavos)) {
      problemas.push(
        `Valor ${trecho} aparece no documento, mas não é nenhum valor informado no caso. Confira antes de usar.`,
      );
    }
  }
  if (
    caso.valorPagoCentavos !== null &&
    !documento.includes(formatarCentavos(caso.valorPagoCentavos))
  ) {
    problemas.push('O valor pago ou cobrado informado não aparece no documento.');
  }

  // Datas: só a data do fato informada.
  const datasNoDocumento = documento.match(/\b\d{2}\/\d{2}\/\d{4}\b/g) ?? [];
  for (const data of datasNoDocumento) {
    if (data !== caso.dataFato.trim()) {
      problemas.push(
        `A data ${data} aparece no documento, mas a data do fato informada é ${caso.dataFato.trim()}. Confira antes de usar.`,
      );
    }
  }

  // Citações: só a Lei nº 9.099/95 (Juizados Especiais). Nada de artigo/súmula inventados.
  const leis = documento.match(/Lei\s+(?:n[ºo.]?\s*)?[\d.]+(?:\/\d{2,4})?/gi) ?? [];
  for (const lei of leis) {
    const normalizada = lei.replace(/\s+/g, ' ').toLowerCase();
    if (!normalizada.includes('9.099/95') && !normalizada.includes('9099/95')) {
      problemas.push(
        `Citação "${lei}" não foi conferida neste app. Remova ou confirme com um profissional antes de usar.`,
      );
    }
  }
  const artigos = documento.match(/\bart(?:igo|\.)\s*\d+/gi) ?? [];
  for (const artigo of artigos) {
    problemas.push(
      `Citação "${artigo}" não foi conferida neste app. Remova ou confirme com um profissional antes de usar.`,
    );
  }
  const sumulas = documento.match(/s[úu]mula\s*(?:n[ºo.]?\s*)?\d+/gi) ?? [];
  for (const sumula of sumulas) {
    problemas.push(
      `Citação "${sumula}" não foi conferida neste app. Remova ou confirme com um profissional antes de usar.`,
    );
  }

  // Nomes: autor e outra parte precisam estar no documento.
  const documentoMinusculo = documento.toLowerCase();
  if (
    caso.nomeAutor.trim() !== '' &&
    !documentoMinusculo.includes(caso.nomeAutor.trim().toLowerCase())
  ) {
    problemas.push('Seu nome não aparece no documento.');
  }
  if (
    caso.nomeOutraParte.trim() !== '' &&
    !documentoMinusculo.includes(caso.nomeOutraParte.trim().toLowerCase())
  ) {
    problemas.push('O nome da outra parte não aparece no documento.');
  }

  return { ok: problemas.length === 0, problemas };
}
