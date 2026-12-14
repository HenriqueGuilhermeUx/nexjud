import { describe, expect, it } from "vitest";
import type { PacoteDoCaso } from "./tipos";
import { triagemJec, checklistProvas } from "./triagem";
import { conferirPeticao, placarPorPedido, validarDecisao } from "./validadores";
import { aprovarDocumento, aprovacaoValida, montarPeticao, orientacaoProtocolo } from "./redacao";

const SM = { valorCentavos: 162100, fonteOficial: "https://www.gov.br", consultadoEm: "2026-12-14" };

const casoFicticio = (porta: PacoteDoCaso["porta"]): PacoteDoCaso => ({
  versao: 1,
  id: "caso-ficticio-1",
  criadoEm: "2026-12-14T12:00:00Z",
  atualizadoEm: "2026-12-14T12:00:00Z",
  porta,
  tipoCaso: "compra_nao_entregue_ou_defeito",
  materia: "consumo",
  tribunalPiloto: "TJSP",
  sistemaTribunal: "eproc",
  comarca: "Santos",
  autor: { nome: "Maria Exemplo", documento: "000.000.000-00", endereco: "Rua Exemplo, 1", cidade: "Santos", uf: "SP" },
  reus: [{ nome: "Loja Exemplo S.A.", tipo: "empresa_privada", endereco: "Av. Exemplo, 100", cidade: "São Paulo", uf: "SP" }],
  fatos: [
    { id: "f1", data: "2026-11-02", texto: "Comprou uma geladeira no site da loja", provaIds: ["p1"] },
    { id: "f2", data: "2026-11-20", texto: "O prazo de entrega venceu sem entrega", provaIds: ["p2"] },
  ],
  provas: [
    { id: "p1", descricao: "Nota fiscal da compra", tipo: "pdf" },
    { id: "p2", descricao: "Print do rastreio e da reclamação", tipo: "print" },
  ],
  pedidos: [
    { id: "ped1", tipo: "restituicao", descricao: "devolução do valor pago", valorCentavos: 289900 },
    { id: "ped2", tipo: "danos_morais", descricao: "indenização pelo transtorno", valorCentavos: 300000 },
  ],
  decisoes: [
    {
      id: "d1",
      numeroProcesso: "1001234-56.2026.8.26.0562",
      orgao: "Turma Recursal do TJSP (exemplo fictício)",
      dataJulgamento: "2026-10-10",
      trechoEmentaLiteral: "Compra não entregue no prazo. Restituição do valor pago devida ao consumidor, sem prejuízo de indenização quando demonstrado transtorno concreto.",
      linkOficial: "https://esaj.tjsp.jus.br/exemplo-inteiro-teor.pdf",
      fonteBusca: "consulta oficial de jurisprudência do TJSP (registro fictício de teste)",
      buscadaEm: "2026-12-14T12:00:00Z",
      pedidoIdsRelacionados: ["ped1"],
      sentido: "favoravel",
    },
  ],
  precisaPericiaComplexa: false,
  consentimentos: [
    { concedido: true, texto: "Uso dos dados para montar meu documento.", versaoTexto: "v1", finalidade: "uso_do_caso" },
  ],
  retencao: { excluirAposDias: 90 },
});

const redacao = {
  fatos:
    "Em 02/11/2026, a autora comprou uma geladeira no site da ré (doc. 1). Em 20/11/2026, o prazo de entrega venceu sem que o produto fosse entregue (doc. 2).",
  direito:
    "A relação é de consumo. O CDC art. 35 permite exigir o cumprimento da oferta ou a restituição do valor pago, e o CDC art. 14 trata da responsabilidade do fornecedor pelo serviço.",
};

describe("triagem JEC", () => {
  it("caso de consumo até 20 SM cabe sem advogado", () => {
    expect(triagemJec(casoFicticio("seu_direito"), SM).desfecho).toBe("cabe_sem_advogado");
  });
  it("entre 20 e 40 SM exige advogado; renúncia expressa muda o desfecho", () => {
    const p = casoFicticio("seu_direito");
    p.pedidos = [{ id: "x", tipo: "danos_materiais", descricao: "valor alto", valorCentavos: SM.valorCentavos * 25 }];
    expect(triagemJec(p, SM).desfecho).toBe("cabe_com_advogado");
    p.renunciaExcedente = true;
    expect(triagemJec(p, SM).desfecho).toBe("cabe_sem_advogado");
  });
  it("acima de 40 SM, matéria excluída, ente público e perícia não cabem", () => {
    const alto = casoFicticio("seu_direito");
    alto.pedidos = [{ id: "x", tipo: "danos_materiais", descricao: "alto", valorCentavos: SM.valorCentavos * 41 }];
    expect(triagemJec(alto, SM).desfecho).toBe("nao_cabe_jec");
    const trab = casoFicticio("seu_direito"); trab.materia = "trabalhista";
    expect(triagemJec(trab, SM).desfecho).toBe("nao_cabe_jec");
    const pub = casoFicticio("seu_direito"); pub.reus[0].tipo = "ente_publico_federal";
    expect(triagemJec(pub, SM).desfecho).toBe("nao_cabe_jec");
    const per = casoFicticio("seu_direito"); per.precisaPericiaComplexa = true;
    expect(triagemJec(per, SM).desfecho).toBe("nao_cabe_jec");
  });
  it("sem fonte oficial do salário mínimo, não calcula de memória", () => {
    expect(triagemJec(casoFicticio("seu_direito"), { valorCentavos: 0, fonteOficial: "", consultadoEm: "" }).desfecho)
      .toBe("falta_informacao");
  });
  it("checklist aponta fato sem prova e endereço faltante", () => {
    const p = casoFicticio("seu_direito");
    p.fatos[0].provaIds = []; delete p.reus[0].endereco;
    const lista = checklistProvas(p).join(" ");
    expect(lista).toContain("Juntar prova");
    expect(lista).toContain("citação");
  });
});

describe("validadores anti-invenção", () => {
  it("decisão sem fonte oficial ou sem registro é recusada", () => {
    const p = casoFicticio("seu_direito");
    const ruim = { ...p.decisoes[0], linkOficial: "https://exemplo.com/decisao", fonteBusca: "" };
    expect(validarDecisao(ruim, p).length).toBeGreaterThan(0);
    expect(validarDecisao(p.decisoes[0], p)).toEqual([]);
  });
  it("petição do caso fictício passa; valor, data, súmula e promessa fora do pacote reprovam", () => {
    const p = casoFicticio("seu_direito");
    const texto = montarPeticao(p, redacao);
    expect(conferirPeticao(texto, p).aprovada).toBe(true);
    expect(conferirPeticao(texto + "\nPeço ainda R$ 9.999,99.", p).aprovada).toBe(false);
    expect(conferirPeticao(texto + "\nEm 01/01/2020 houve promessa.", p).aprovada).toBe(false);
    expect(conferirPeticao(texto + "\nConforme súmula do tribunal.", p).aprovada).toBe(false);
    expect(conferirPeticao(texto + "\nResultado garantido.", p).aprovada).toBe(false);
    expect(conferirPeticao(texto.replace("CDC art. 35", "CDC art. 999"), p).aprovada).toBe(false);
  });
  it("placar conta decisões com link, sem percentual", () => {
    const placar = placarPorPedido(casoFicticio("nexjud"));
    expect(placar[0].favoraveis).toHaveLength(1);
    expect(placar[1].favoraveis).toHaveLength(0);
  });
});

describe("ponta a ponta nas duas portas", () => {
  it.each(["seu_direito", "nexjud"] as const)("porta %s: triagem → petição → aprovação por hash → orientação", async (porta) => {
    const p = casoFicticio(porta);
    expect(triagemJec(p, SM).desfecho).toBe("cabe_sem_advogado");
    const texto = montarPeticao(p, redacao);
    const { pacote: aprovado, erros } = await aprovarDocumento(p, texto, porta === "nexjud" ? "advogado" : "cidadao");
    expect(erros).toEqual([]);
    expect(await aprovacaoValida(aprovado, texto)).toBe(true);
    expect(await aprovacaoValida(aprovado, texto + " ")).toBe(false); // regenerou, aprova de novo
    const orientacao = orientacaoProtocolo(p).join(" ");
    expect(orientacao).toContain("decide protocolar");
    if (porta === "seu_direito") expect(orientacao).toContain("nunca compartilhe senha");
    else expect(orientacao).toContain("não faz login nem clica por você");
  });
});
