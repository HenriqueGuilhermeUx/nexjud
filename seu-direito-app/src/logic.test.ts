/**
 * Testes da lógica pura, sem framework pesado.
 * Rodar (depois de npm install): npm run test:logic
 * Qualquer assert que falhar lança erro e o processo sai com código != 0.
 */
import type { CasoPequenasCausas } from './logic';
import {
  checklistProvas,
  conferirDocumento,
  formatarCentavos,
  montarDocumento,
  parseValorParaCentavos,
  triarCaso,
  validarDataBR,
} from './logic';

let totalAsserts = 0;

function assert(condicao: boolean, mensagem: string): void {
  totalAsserts += 1;
  if (!condicao) {
    throw new Error(`ASSERT FALHOU: ${mensagem}`);
  }
}

function assertIgual<T>(obtido: T, esperado: T, mensagem: string): void {
  totalAsserts += 1;
  if (obtido !== esperado) {
    throw new Error(
      `ASSERT FALHOU: ${mensagem} — esperado ${String(esperado)}, obtido ${String(obtido)}`,
    );
  }
}

// Caso fictício completo (nenhuma pessoa ou empresa real).
// Salário mínimo fictício de R$ 1.500,00 só para a conta do teste:
// teto sem advogado = R$ 30.000,00; teto com advogado = R$ 60.000,00.
const casoCompleto: CasoPequenasCausas = {
  tipo: 'compra',
  nomeAutor: 'Maria Exemplo da Silva',
  documentoAutor: '000.000.000-00',
  cidadeAutor: 'Santos/SP',
  nomeOutraParte: 'Loja Exemplo LTDA',
  documentoOutraParte: '00.000.000/0001-00',
  fatos:
    'Comprei um celular pelo site da loja e paguei por Pix. O prazo de entrega passou, o produto nunca chegou e a loja parou de responder às minhas mensagens.',
  dataFato: '10/01/2026',
  valorPagoCentavos: 189990, // R$ 1.899,90
  indenizacaoCentavos: 200000, // R$ 2.000,00 — decisão da pessoa no exemplo
  salarioMinimoCentavos: 150000, // fictício, só para o teste
  salarioMinimoConfirmadoFonteOficial: true,
  fonteSalarioMinimo: 'gov.br (exemplo de teste)',
  precisaPericia: false,
  casoComplexo: false,
};

// --- parse e formatação de valores ---
assertIgual(parseValorParaCentavos('1.899,90'), 189990, 'parse 1.899,90');
assertIgual(parseValorParaCentavos('R$ 2.000,00'), 200000, 'parse com R$');
assertIgual(parseValorParaCentavos('1500'), 150000, 'parse inteiro');
assertIgual(parseValorParaCentavos('1.500'), 150000, 'parse ponto de milhar');
assertIgual(parseValorParaCentavos('10.50'), 1050, 'parse ponto decimal');
assertIgual(parseValorParaCentavos(''), null, 'parse vazio recusa');
assertIgual(parseValorParaCentavos('abc'), null, 'parse letras recusa');
assertIgual(parseValorParaCentavos('-10,00'), null, 'parse negativo recusa');
assertIgual(parseValorParaCentavos('10,999'), null, 'parse 3 casas recusa');
assertIgual(formatarCentavos(189990), 'R$ 1.899,90', 'formata 189990');
assertIgual(formatarCentavos(3000000), 'R$ 30.000,00', 'formata teto');
assertIgual(formatarCentavos(5), 'R$ 0,05', 'formata centavos');

// --- datas ---
assert(validarDataBR('10/01/2026'), 'data válida');
assert(validarDataBR('29/02/2024'), '29/02 em ano bissexto');
assert(!validarDataBR('29/02/2026'), '29/02 fora de ano bissexto recusa');
assert(!validarDataBR('31/04/2026'), '31/04 recusa');
assert(!validarDataBR('2026-01-10'), 'formato ISO recusa aqui');

// --- caso completo: cabe sem advogado, documento monta e confere ---
const triagem = triarCaso(casoCompleto);
assertIgual(triagem.status, 'cabe', 'caso completo cabe sem advogado');
assertIgual(triagem.totalCentavos, 389990, 'total = pago + indenização');
assertIgual(triagem.tetoSemAdvogadoCentavos, 3000000, 'teto 20 salários');
assertIgual(triagem.tetoComAdvogadoCentavos, 6000000, 'teto 40 salários');

const documento = montarDocumento(casoCompleto);
assert(documento.includes('Maria Exemplo da Silva'), 'documento tem a autora');
assert(documento.includes('Loja Exemplo LTDA'), 'documento tem a outra parte');
assert(documento.includes('R$ 1.899,90'), 'documento tem o valor pago');
assert(documento.includes('R$ 2.000,00'), 'documento tem a indenização decidida');
assert(documento.includes('R$ 3.899,90'), 'documento tem o total');
assert(documento.includes('10/01/2026'), 'documento tem a data do fato');

const conferencia = conferirDocumento(documento, casoCompleto);
assert(conferencia.ok, `documento do caso confere (problemas: ${conferencia.problemas.join(' | ')})`);
assertIgual(conferencia.problemas.length, 0, 'sem problemas na conferência');

// --- checklist por tipo ---
const checklist = checklistProvas('compra');
assert(checklist.length >= 8, 'checklist de compra tem itens específicos e comuns');
assert(
  checklist.some((item) => item.toLowerCase().includes('nota fiscal')),
  'checklist de compra pede nota fiscal',
);
assert(checklistProvas('voo').some((item) => item.toLowerCase().includes('localizador')), 'checklist de voo pede localizador');

// --- acima de 20 e até 40 salários: cabe com advogado ---
const casoComAdvogado: CasoPequenasCausas = {
  ...casoCompleto,
  valorPagoCentavos: 3500000, // R$ 35.000,00
  indenizacaoCentavos: null,
};
assertIgual(triarCaso(casoComAdvogado).status, 'cabe_com_advogado', 'faixa 20–40 exige advogado');

// --- acima do teto de 40 salários: não cabe ---
const casoAcimaDoTeto: CasoPequenasCausas = {
  ...casoCompleto,
  valorPagoCentavos: 7000000, // R$ 70.000,00
  indenizacaoCentavos: null,
};
const triagemAcima = triarCaso(casoAcimaDoTeto);
assertIgual(triagemAcima.status, 'nao_cabe', 'acima de 40 salários não cabe');
assert(
  triagemAcima.motivos.some((m) => m.includes('Defensoria')),
  'acima do teto menciona Defensoria (não esconde alternativa)',
);

// --- perícia / complexidade: não cabe neste caminho ---
assertIgual(
  triarCaso({ ...casoCompleto, precisaPericia: true }).status,
  'nao_cabe',
  'perícia não cabe no caminho simples',
);
assertIgual(
  triarCaso({ ...casoCompleto, casoComplexo: true }).status,
  'nao_cabe',
  'caso complexo não cabe no caminho simples',
);

// --- falta de salário mínimo confirmado: falta informação ---
const semSalario: CasoPequenasCausas = {
  ...casoCompleto,
  salarioMinimoCentavos: null,
  salarioMinimoConfirmadoFonteOficial: false,
  fonteSalarioMinimo: '',
};
const triagemSemSalario = triarCaso(semSalario);
assertIgual(triagemSemSalario.status, 'falta_informacao', 'sem salário mínimo falta informação');
assert(
  triagemSemSalario.motivos.some((m) => m.toLowerCase().includes('salário mínimo')),
  'motivo explica o salário mínimo em fonte oficial',
);
assertIgual(
  triarCaso({ ...casoCompleto, salarioMinimoConfirmadoFonteOficial: false }).status,
  'falta_informacao',
  'salário sem confirmação em fonte oficial também falta',
);

// --- outros campos faltantes ---
assertIgual(
  triarCaso({ ...casoCompleto, nomeOutraParte: '' }).status,
  'falta_informacao',
  'sem outra parte falta informação',
);
assertIgual(
  triarCaso({ ...casoCompleto, dataFato: '32/13/2026' }).status,
  'falta_informacao',
  'data inválida falta informação',
);

// --- conferência recusa valor inventado ---
const documentoComValorInventado = `${documento}\nPeço também R$ 9.999,99 de multa.`;
const conferenciaInventado = conferirDocumento(documentoComValorInventado, casoCompleto);
assert(!conferenciaInventado.ok, 'conferência recusa valor inventado');
assert(
  conferenciaInventado.problemas.some((p) => p.includes('9.999,99')),
  'problema aponta o valor inventado',
);

// --- conferência recusa data inventada e citação não conferida ---
const documentoComDataInventada = `${documento}\nFato ocorrido em 25/12/2025.`;
assert(
  !conferirDocumento(documentoComDataInventada, casoCompleto).ok,
  'conferência recusa data fora do caso',
);
const documentoComCitacao = `${documento}\nConforme o artigo 999 do Código Exemplo.`;
assert(
  !conferirDocumento(documentoComCitacao, casoCompleto).ok,
  'conferência recusa citação de artigo não conferida',
);

// --- sem indenização: documento não inventa pedido de indenização ---
const semIndenizacao: CasoPequenasCausas = { ...casoCompleto, indenizacaoCentavos: null };
const documentoSemIndenizacao = montarDocumento(semIndenizacao);
assert(
  !documentoSemIndenizacao.includes('indenização de'),
  'sem indenização decidida, documento não pede indenização',
);
assert(
  conferirDocumento(documentoSemIndenizacao, semIndenizacao).ok,
  'documento sem indenização confere',
);

console.log(`OK — ${totalAsserts} asserts passaram (logic.test.ts).`);
