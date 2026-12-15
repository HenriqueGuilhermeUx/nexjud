import type { PacoteDoCaso } from "./tipos.ts";
import { formatarReais, valorCausaCentavos } from "./tipos.ts";
import { conferirPeticao } from "./validadores.ts";

// Redação híbrida: o código monta o exato (partes, pedidos, valores, documentos,
// jurisprudência registrada); fatos e direito vêm de fora (modelo ou advogado)
// e passam pela conferência anti-invenção antes de virar documento.

export interface RedacaoLivre {
  fatos: string; // só fatos do pacote, ordem cronológica, prova marcada como (doc. N)
  direito: string; // lei só da lista conferida, sem promessa
}

const NOME_ACAO: Record<PacoteDoCaso["tipoCaso"], string> = {
  compra_nao_entregue_ou_defeito: "Ação de obrigação de fazer cumulada com indenização",
  cobranca_indevida_ou_negativacao: "Ação declaratória de inexistência de débito cumulada com indenização",
  voo: "Ação de indenização por danos materiais e morais",
  servico_nao_prestado: "Ação de restituição cumulada com indenização",
  outro_consumo: "Ação de indenização",
};

const ROTULO_PEDIDO: Record<string, string> = {
  restituicao: "restituição",
  danos_materiais: "danos materiais",
  danos_morais: "danos morais",
  obrigacao_de_fazer: "obrigação de fazer",
  declaratoria: "declaração",
  tutela_urgencia: "tutela de urgência",
};

const paraBr = (iso: string) => { const [a, m, d] = iso.split("-"); return `${d}/${m}/${a}`; };

export function montarPeticao(pacote: PacoteDoCaso, redacao: RedacaoLivre): string {
  const reus = pacote.reus.map((r) => r.nome).join(", ");
  const pedidos = pacote.pedidos
    .map((p, i) => {
      const valor = p.valorCentavos ? `, no valor de ${formatarReais(p.valorCentavos)}` : "";
      return `${i + 1}. ${ROTULO_PEDIDO[p.tipo] ?? p.tipo}: ${p.descricao}${valor};`;
    })
    .join("\n");
  const documentos = pacote.provas.map((p, i) => `doc. ${i + 1} — ${p.descricao}`).join("\n");
  const jurisprudencia = pacote.decisoes.length
    ? pacote.decisoes
        .map(
          (d) =>
            `- ${d.orgao}, processo ${d.numeroProcesso}, julgado em ${paraBr(d.dataJulgamento)}: "${d.trechoEmentaLiteral}" (inteiro teor: ${d.linkOficial})`,
        )
        .join("\n")
    : "Sem citação de jurisprudência neste documento.";
  const renuncia = pacote.renunciaExcedente
    ? "\nO autor renuncia expressamente ao valor que exceder o limite do Juizado Especial Cível sem advogado.\n"
    : "";

  return [
    `Excelentíssimo Senhor Juiz de Direito do Juizado Especial Cível${pacote.comarca ? ` da Comarca de ${pacote.comarca}` : ""}`,
    "",
    `${pacote.autor.nome}, já qualificado no cadastro do seu processo, propõe ${NOME_ACAO[pacote.tipoCaso]} em face de ${reus}, pelos fatos e fundamentos a seguir.`,
    "",
    "DOS FATOS",
    redacao.fatos,
    "",
    "DO DIREITO",
    redacao.direito,
    "",
    "DA JURISPRUDÊNCIA CONSULTADA",
    jurisprudencia,
    "",
    "DOS PEDIDOS",
    pedidos,
    renuncia,
    `Valor da causa: ${formatarReais(valorCausaCentavos(pacote))}.`,
    "",
    "DOCUMENTOS JUNTADOS",
    documentos || "Sem documentos listados.",
    "",
    "Documento gerado para revisão. A decisão de protocolar é de quem assina.",
  ].join("\n");
}

export async function hashDocumento(texto: string): Promise<string> {
  const bytes = new TextEncoder().encode(texto);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function aprovarDocumento(
  pacote: PacoteDoCaso,
  texto: string,
  aprovadoPor: "cidadao" | "advogado",
): Promise<{ pacote: PacoteDoCaso; erros: string[] }> {
  const conferencia = conferirPeticao(texto, pacote);
  if (!conferencia.aprovada) return { pacote, erros: conferencia.erros };
  const hash = await hashDocumento(texto);
  return {
    pacote: {
      ...pacote,
      aprovacao: { hashDocumento: hash, aprovadoEm: new Date().toISOString(), aprovadoPor },
      atualizadoEm: new Date().toISOString(),
    },
    erros: [],
  };
}

/** Aprovação vale só para o documento exato: regenerou, aprova de novo. */
export async function aprovacaoValida(pacote: PacoteDoCaso, texto: string): Promise<boolean> {
  if (!pacote.aprovacao) return false;
  return pacote.aprovacao.hashDocumento === (await hashDocumento(texto));
}

export function orientacaoProtocolo(pacote: PacoteDoCaso): string[] {
  const base = [
    "Confira o documento inteiro, com calma. Quem decide protocolar é você.",
    "Separe documento de identidade, CPF, comprovante de endereço e as provas na ordem da lista (doc. 1, doc. 2...).",
    "Guarde cópia de tudo o que entregar.",
  ];
  if (pacote.porta === "seu_direito") {
    return [
      ...base,
      "Sem certificado digital: leve o documento e as provas ao atendimento do Juizado Especial Cível da sua cidade e peça o protocolo. É gratuito em primeira instância.",
      "Com certificado digital ICP-Brasil: no TJSP, o peticionamento do cidadão sem advogado é pelo sistema do tribunal (eproc nas unidades já migradas); o login e o clique final são seus — nunca compartilhe senha ou certificado.",
      "Depois de protocolar, anote o número do seu processo: com ele, você acompanha prazos e decisões, e pode pedir ajuda de advogado ou da Defensoria a qualquer momento. Recurso exige advogado.",
      "Se a outra parte tiver advogado ou o caso ficar complexo, procure advogado ou a Defensoria Pública.",
    ];
  }
  return [
    ...base,
    "Advogado: revise, ajuste a tese se entender necessário, assine e protocole no sistema do tribunal com seu certificado. O NexJud não faz login nem clica por você.",
    "Depois do protocolo, cadastre o número do processo para o acompanhamento de prazos e decisões.",
  ];
}
