import type { DecisaoRegistrada, PacoteDoCaso } from "./tipos.ts";
import { formatarReais, valorCausaCentavos } from "./tipos.ts";

// Validadores anti-invenção. Sem fonte registrada, não cita. Sem estar no pacote, não entra.

/** Lista conferida nossa de artigos citáveis, cada um com fonte oficial. Revisão jurídica pendente. */
export const ARTIGOS_CONFERIDOS: Record<string, { lei: string; fonteOficial: string }> = {
  "CDC art. 6º": { lei: "Lei 8.078/1990", fonteOficial: "https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm" },
  "CDC art. 14": { lei: "Lei 8.078/1990", fonteOficial: "https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm" },
  "CDC art. 18": { lei: "Lei 8.078/1990", fonteOficial: "https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm" },
  "CDC art. 35": { lei: "Lei 8.078/1990", fonteOficial: "https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm" },
  "CDC art. 42": { lei: "Lei 8.078/1990", fonteOficial: "https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm" },
  "Lei 9.099/1995 art. 3º": { lei: "Lei 9.099/1995", fonteOficial: "https://www.planalto.gov.br/ccivil_03/leis/l9099.htm" },
  "Lei 9.099/1995 art. 9º": { lei: "Lei 9.099/1995", fonteOficial: "https://www.planalto.gov.br/ccivil_03/leis/l9099.htm" },
  "Código Civil art. 186": { lei: "Lei 10.406/2002", fonteOficial: "https://www.planalto.gov.br/ccivil_03/leis/2002/l10406compilada.htm" },
  "Código Civil art. 927": { lei: "Lei 10.406/2002", fonteOficial: "https://www.planalto.gov.br/ccivil_03/leis/2002/l10406compilada.htm" },
};

const normalizar = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();

export function validarDecisao(d: DecisaoRegistrada, pacote: PacoteDoCaso): string[] {
  const erros: string[] = [];
  if (!d.fonteBusca || !d.buscadaEm) erros.push(`Decisão ${d.numeroProcesso}: sem registro de origem da busca.`);
  if (!d.trechoEmentaLiteral || d.trechoEmentaLiteral.trim().length < 40)
    erros.push(`Decisão ${d.numeroProcesso}: trecho de ementa literal ausente ou curto demais.`);
  let url: URL | null = null;
  try { url = new URL(d.linkOficial); } catch { /* tratado abaixo */ }
  if (!url || url.protocol !== "https:" || !/\.jus\.br$/.test(url.hostname))
    erros.push(`Decisão ${d.numeroProcesso}: link não é de fonte oficial do Judiciário (.jus.br).`);
  const pedidoIds = new Set(pacote.pedidos.map((p) => p.id));
  if (d.pedidoIdsRelacionados.length === 0 || d.pedidoIdsRelacionados.some((id) => !pedidoIds.has(id)))
    erros.push(`Decisão ${d.numeroProcesso}: pedidos relacionados inexistentes no pacote.`);
  return erros;
}

const PROMESSAS = [
  /garant\w+ (o )?(resultado|ganho|êxito|exito)/i,
  /(resultado|ganho|êxito|exito) garantid\w+/i,
  /certeza de (ganhar|êxito|exito)/i,
  /\b\d{1,3}\s?%\s*(de\s*)?(chance|probabilidade)/i,
  /vai ganhar/i,
  /causa ganha/i,
];

export interface ConferenciaPeticao { aprovada: boolean; erros: string[]; avisos: string[] }

export function conferirPeticao(texto: string, pacote: PacoteDoCaso): ConferenciaPeticao {
  const erros: string[] = [];
  const avisos: string[] = [];
  const textoNorm = normalizar(texto);

  // Valores em R$ só os do pacote (pedidos + valor da causa)
  const valoresPermitidos = new Set<string>();
  for (const p of pacote.pedidos) if (p.valorCentavos) valoresPermitidos.add(normalizar(formatarReais(p.valorCentavos)));
  valoresPermitidos.add(normalizar(formatarReais(valorCausaCentavos(pacote))));
  for (const m of texto.matchAll(/R\$\s?[\d.]+,\d{2}/g)) {
    if (!valoresPermitidos.has(normalizar(m[0]))) erros.push(`Valor fora do pacote do caso: ${m[0]}`);
  }

  // Datas só as dos fatos, das decisões ou a de hoje é responsabilidade de quem gera (não conferida aqui)
  const datasPermitidas = new Set<string>();
  const paraBr = (iso: string) => { const [a, m, d] = iso.split("-"); return `${d}/${m}/${a}`; };
  for (const f of pacote.fatos) if (f.data) datasPermitidas.add(paraBr(f.data));
  for (const d of pacote.decisoes) datasPermitidas.add(paraBr(d.dataJulgamento));
  for (const m of texto.matchAll(/\b\d{2}\/\d{2}\/\d{4}\b/g)) {
    if (!datasPermitidas.has(m[0])) erros.push(`Data fora do pacote do caso: ${m[0]}`);
  }

  // Número de processo só o das decisões registradas
  const processosPermitidos = new Set(pacote.decisoes.map((d) => d.numeroProcesso));
  for (const m of texto.matchAll(/\b\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}\b/g)) {
    if (!processosPermitidos.has(m[0])) erros.push(`Número de processo sem registro de origem: ${m[0]}`);
  }

  // Lei só da lista conferida; súmula/enunciado de memória, nunca
  if (/s[úu]mula|enunciado/i.test(texto)) erros.push("Súmula/enunciado citado sem registro de fonte conferida.");
  for (const m of texto.matchAll(/(CDC|C[óo]digo Civil|Lei 9\.099\/1995)\s+art\.\s*\d+º?/gi)) {
    const chave = Object.keys(ARTIGOS_CONFERIDOS).find((k) => normalizar(k) === normalizar(m[0]));
    if (!chave) erros.push(`Artigo fora da lista conferida: ${m[0]}`);
  }

  // Decisões citadas precisam estar registradas e válidas, com trecho literal
  for (const d of pacote.decisoes) {
    erros.push(...validarDecisao(d, pacote));
    if (texto.includes(d.numeroProcesso) && !textoNorm.includes(normalizar(d.trechoEmentaLiteral).slice(0, 80)))
      erros.push(`Decisão ${d.numeroProcesso} citada sem o trecho literal da ementa.`);
  }

  for (const padrao of PROMESSAS) {
    if (padrao.test(texto)) erros.push("Linguagem de promessa de resultado detectada.");
  }
  if (/\{\{.*?\}\}|\[preencher\]|TODO/i.test(texto)) erros.push("Marcador não preenchido na petição.");

  for (const fato of pacote.fatos) {
    if (fato.data && !texto.includes(paraBr(fato.data)))
      avisos.push(`Fato com data não aparece na petição: "${fato.texto}"`);
  }
  return { aprovada: erros.length === 0, erros, avisos };
}

/** Placar simples por pedido: contagens com link, sem percentual de êxito. */
export function placarPorPedido(pacote: PacoteDoCaso) {
  return pacote.pedidos.map((pedido) => {
    const relacionadas = pacote.decisoes.filter((d) => d.pedidoIdsRelacionados.includes(pedido.id));
    return {
      pedidoId: pedido.id,
      favoraveis: relacionadas.filter((d) => d.sentido === "favoravel"),
      contrarias: relacionadas.filter((d) => d.sentido === "contrario"),
      mistas: relacionadas.filter((d) => d.sentido === "misto"),
    };
  });
}
