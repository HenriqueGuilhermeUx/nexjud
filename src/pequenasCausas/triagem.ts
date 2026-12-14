import type { Materia, PacoteDoCaso, TipoReu } from "./tipos.ts";
import { valorCausaCentavos } from "./tipos.ts";

// Triagem determinística do Juizado Especial Cível (Lei 9.099/1995).
// Regra em código, não em prompt: mesma entrada, mesma decisão.
// O salário mínimo NUNCA vem de memória: quem chama informa valor + fonte oficial + data.

export interface SalarioMinimo {
  valorCentavos: number;
  fonteOficial: string;
  consultadoEm: string;
}

export type ResultadoTriagem =
  | { desfecho: "cabe_sem_advogado"; tetoCentavos: number; alertas: string[] }
  | { desfecho: "cabe_com_advogado"; motivo: string; alertas: string[] }
  | { desfecho: "nao_cabe_jec"; motivo: string; encaminhamento: string; alertas: string[] }
  | { desfecho: "falta_informacao"; perguntas: string[]; alertas: string[] };

const MATERIAS_EXCLUIDAS: Partial<Record<Materia, string>> = {
  trabalhista: "matéria trabalhista não vai ao Juizado Especial Cível",
  familia: "matéria de família não vai ao Juizado Especial Cível",
  alimentos: "alimentos não vão ao Juizado Especial Cível",
  fiscal: "matéria fiscal não vai ao Juizado Especial Cível",
  falencia: "falência não vai ao Juizado Especial Cível",
  heranca: "herança/inventário não vai ao Juizado Especial Cível",
  acidente_trabalho: "acidente de trabalho não vai ao Juizado Especial Cível",
  estado_capacidade: "estado e capacidade das pessoas não vão ao Juizado Especial Cível",
};

const REUS_FORA_DO_JEC: Partial<Record<TipoReu, { motivo: string; encaminhamento: string }>> = {
  ente_publico_municipal_estadual: {
    motivo: "réu é ente público municipal/estadual",
    encaminhamento: "Juizado Especial da Fazenda Pública, Defensoria Pública ou advogado",
  },
  ente_publico_federal: {
    motivo: "réu é ente público federal",
    encaminhamento: "Juizado Especial Federal, Defensoria Pública ou advogado",
  },
  massa_falida: { motivo: "réu é massa falida", encaminhamento: "advogado ou Defensoria Pública" },
  insolvente: { motivo: "réu insolvente", encaminhamento: "advogado ou Defensoria Pública" },
  preso: { motivo: "réu preso", encaminhamento: "advogado ou Defensoria Pública" },
  incapaz: { motivo: "réu incapaz", encaminhamento: "advogado ou Defensoria Pública" },
};

export function triagemJec(pacote: PacoteDoCaso, salarioMinimo: SalarioMinimo): ResultadoTriagem {
  const alertas: string[] = [];
  const perguntas: string[] = [];

  if (!salarioMinimo.fonteOficial || salarioMinimo.valorCentavos <= 0) {
    return {
      desfecho: "falta_informacao",
      perguntas: ["Confirmar o salário mínimo vigente em fonte oficial antes de calcular o teto."],
      alertas,
    };
  }

  const materiaExcluida = MATERIAS_EXCLUIDAS[pacote.materia];
  if (materiaExcluida) {
    return {
      desfecho: "nao_cabe_jec",
      motivo: materiaExcluida,
      encaminhamento: "advogado ou Defensoria Pública",
      alertas,
    };
  }

  for (const reu of pacote.reus) {
    const fora = REUS_FORA_DO_JEC[reu.tipo];
    if (fora) return { desfecho: "nao_cabe_jec", ...fora, alertas };
  }

  if (pacote.precisaPericiaComplexa) {
    return {
      desfecho: "nao_cabe_jec",
      motivo: "o caso precisa de perícia complexa",
      encaminhamento: "advogado ou Defensoria Pública",
      alertas,
    };
  }

  if (pacote.pedidos.length === 0) perguntas.push("Quais são os pedidos e os valores decididos por você?");
  if (pacote.fatos.length === 0) perguntas.push("Conte os fatos em ordem, com as datas que você sabe.");
  if (pacote.reus.length === 0) perguntas.push("Quem é a outra parte?");
  if (perguntas.length > 0) return { desfecho: "falta_informacao", perguntas, alertas };

  const tetoSemAdvogado = salarioMinimo.valorCentavos * 20;
  const tetoJec = salarioMinimo.valorCentavos * 40;
  const valor = valorCausaCentavos(pacote);

  if (valor > tetoJec) {
    return {
      desfecho: "nao_cabe_jec",
      motivo: "valor acima de 40 salários mínimos",
      encaminhamento: "Justiça Comum, com advogado ou Defensoria Pública",
      alertas,
    };
  }
  if (valor > tetoSemAdvogado) {
    if (pacote.renunciaExcedente === true) {
      alertas.push(
        "Renúncia ao excedente registrada por decisão sua: ela é definitiva e você não recebe a parte renunciada.",
      );
      return { desfecho: "cabe_sem_advogado", tetoCentavos: tetoSemAdvogado, alertas };
    }
    return {
      desfecho: "cabe_com_advogado",
      motivo: "entre 20 e 40 salários mínimos, o Juizado exige advogado (ou renúncia expressa ao excedente)",
      alertas,
    };
  }

  if (pacote.sistemaTribunal === "a_confirmar") {
    alertas.push("Confirmar a comarca e o sistema do tribunal (eproc/e-SAJ) antes de protocolar.");
  }
  alertas.push("Recurso no Juizado exige advogado, mesmo quando a entrada é sem advogado.");
  return { desfecho: "cabe_sem_advogado", tetoCentavos: tetoSemAdvogado, alertas };
}

export function checklistProvas(pacote: PacoteDoCaso): string[] {
  const pendencias: string[] = [];
  const provaIds = new Set(pacote.provas.map((p) => p.id));
  for (const fato of pacote.fatos) {
    if (!fato.data) pendencias.push(`Confirmar a data do fato: "${fato.texto}"`);
    if (fato.provaIds.length === 0) pendencias.push(`Juntar prova do fato: "${fato.texto}"`);
    for (const id of fato.provaIds) {
      if (!provaIds.has(id)) pendencias.push(`Prova citada não está no pacote: ${id}`);
    }
  }
  if (!pacote.autor.documento) pendencias.push("Documento de identidade e CPF do autor (só na hora da petição).");
  if (!pacote.autor.endereco) pendencias.push("Endereço completo do autor para a petição.");
  for (const reu of pacote.reus) {
    if (!reu.endereco) pendencias.push(`Endereço da outra parte (${reu.nome}) para citação.`);
  }
  return pendencias;
}
