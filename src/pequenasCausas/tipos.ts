// Pacote do caso — contrato único do módulo Pequenas Causas (Seu Direito + NexJud).
// Implementação nossa, do zero. Schema versionado: mudanças incompatíveis sobem a versão.

export const PACOTE_VERSAO = 1 as const;

export type TipoCaso =
  | "compra_nao_entregue_ou_defeito"
  | "cobranca_indevida_ou_negativacao"
  | "voo"
  | "servico_nao_prestado"
  | "outro_consumo";

export type Materia =
  | "consumo"
  | "cobranca"
  | "dano_material"
  | "trabalhista"
  | "familia"
  | "alimentos"
  | "fiscal"
  | "falencia"
  | "heranca"
  | "acidente_trabalho"
  | "estado_capacidade"
  | "outra";

export type TipoReu =
  | "empresa_privada"
  | "pessoa_fisica"
  | "ente_publico_municipal_estadual"
  | "ente_publico_federal"
  | "massa_falida"
  | "insolvente"
  | "preso"
  | "incapaz";

export interface Parte {
  nome: string;
  documento?: string; // CPF/CNPJ — só coletar quando necessário à petição (minimização LGPD)
  endereco?: string;
  cidade?: string;
  uf?: string;
}

export interface Fato {
  id: string;
  data?: string; // ISO yyyy-mm-dd; ausente = data a confirmar, nunca inventar
  dataAproximada?: boolean;
  texto: string;
  provaIds: string[];
}

export interface Prova {
  id: string;
  descricao: string;
  tipo: "foto" | "print" | "pdf" | "documento" | "outro";
  arquivoNome?: string;
}

export type TipoPedido =
  | "restituicao"
  | "danos_materiais"
  | "danos_morais"
  | "obrigacao_de_fazer"
  | "declaratoria"
  | "tutela_urgencia";

export interface Pedido {
  id: string;
  tipo: TipoPedido;
  descricao: string;
  valorCentavos?: number; // decisão do usuário/advogado; o sistema nunca sugere valor
}

export interface DecisaoRegistrada {
  id: string;
  numeroProcesso: string;
  orgao: string;
  dataJulgamento: string; // ISO
  trechoEmentaLiteral: string;
  linkOficial: string; // inteiro teor em fonte oficial do tribunal
  fonteBusca: string; // registro de origem: onde a busca foi feita
  buscadaEm: string; // ISO datetime
  pedidoIdsRelacionados: string[];
  sentido: "favoravel" | "contrario" | "misto";
}

export interface Consentimento {
  concedido: boolean;
  texto: string;
  versaoTexto: string;
  concedidoEm?: string;
  finalidade: "uso_do_caso" | "encaminhamento_advogado";
}

export interface PacoteDoCaso {
  versao: typeof PACOTE_VERSAO;
  id: string;
  criadoEm: string;
  atualizadoEm: string;
  porta: "seu_direito" | "nexjud";
  tipoCaso: TipoCaso;
  materia: Materia;
  tribunalPiloto: "TJSP";
  sistemaTribunal: "eproc" | "e-saj" | "a_confirmar";
  comarca?: string;
  autor: Parte;
  reus: Array<Parte & { tipo: TipoReu }>;
  fatos: Fato[];
  provas: Prova[];
  pedidos: Pedido[];
  decisoes: DecisaoRegistrada[];
  precisaPericiaComplexa: boolean;
  renunciaExcedente?: boolean; // decisão explícita do usuário, com aviso de irreversibilidade
  consentimentos: Consentimento[];
  aprovacao?: { hashDocumento: string; aprovadoEm: string; aprovadoPor: "cidadao" | "advogado" };
  retencao: { excluirAposDias: number }; // LGPD: padrão curto, exclusão a pedido a qualquer tempo
}

export const valorCausaCentavos = (p: PacoteDoCaso): number =>
  p.pedidos.reduce((soma, pedido) => soma + (pedido.valorCentavos ?? 0), 0);

export const formatarReais = (centavos: number): string =>
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
