import { useMemo, useState } from "react";
import type { PacoteDoCaso, TipoCaso } from "@/pequenasCausas/tipos";
import { triagemJec, checklistProvas } from "@/pequenasCausas/triagem";
import { conferirPeticao, placarPorPedido } from "@/pequenasCausas/validadores";
import { aprovarDocumento, montarPeticao, orientacaoProtocolo } from "@/pequenasCausas/redacao";
import { trackSeuDireitoFunnel } from "@/lib/marketingAttribution";

// Módulo Pequenas Causas — um motor, duas portas.
// Seu Direito: até a porta de saída (documento + orientação; protocolar é decisão do cidadão).
// NexJud: cliente preenche, advogado revisa, aprova e assina. Sem login/senha/clique por ninguém.

const TIPOS: Array<{ valor: TipoCaso; rotulo: string; direito: string }> = [
  {
    valor: "compra_nao_entregue_ou_defeito",
    rotulo: "Compra não entregue ou com defeito",
    direito:
      "A relação é de consumo. O CDC art. 35 permite exigir o cumprimento da oferta ou a restituição do valor pago, e o CDC art. 18 trata dos vícios do produto.",
  },
  {
    valor: "cobranca_indevida_ou_negativacao",
    rotulo: "Cobrança indevida ou nome negativado",
    direito:
      "A relação é de consumo. O CDC art. 42 veda a cobrança de dívida já paga ou inexistente nos termos da lei, e o CDC art. 14 trata da responsabilidade do fornecedor.",
  },
  {
    valor: "voo",
    rotulo: "Problema com voo",
    direito:
      "A relação é de consumo e o CDC art. 14 trata da responsabilidade do fornecedor pela falha na prestação do serviço, sem prejuízo das normas da aviação civil aplicáveis ao caso concreto.",
  },
  {
    valor: "servico_nao_prestado",
    rotulo: "Serviço pago e não prestado",
    direito:
      "A relação é de consumo. O CDC art. 35 permite exigir o cumprimento da oferta ou a restituição do valor pago quando o serviço não é prestado como contratado.",
  },
];

export default function PequenasCausas({ porta }: { porta: "seu_direito" | "nexjud" }) {
  const cidadao = porta === "seu_direito";
  const [tipo, setTipo] = useState<TipoCaso>("compra_nao_entregue_ou_defeito");
  const [autor, setAutor] = useState("");
  const [reu, setReu] = useState("");
  const [fatos, setFatos] = useState("");
  const [valorPago, setValorPago] = useState("");
  const [valorMoral, setValorMoral] = useState("");
  const [salarioMinimo, setSalarioMinimo] = useState("");
  const [consentimento, setConsentimento] = useState(false);
  const [consentimentoLead, setConsentimentoLead] = useState(false);
  const [documento, setDocumento] = useState("");
  const [hashAprovado, setHashAprovado] = useState("");
  const [erros, setErros] = useState<string[]>([]);

  const pacote = useMemo<PacoteDoCaso>(() => {
    const centavos = (v: string) => Math.round(parseFloat(v.replace(/\./g, "").replace(",", ".")) * 100) || 0;
    return {
      versao: 1,
      id: "rascunho-local",
      criadoEm: new Date().toISOString(),
      atualizadoEm: new Date().toISOString(),
      porta,
      tipoCaso: tipo,
      materia: "consumo",
      tribunalPiloto: "TJSP",
      sistemaTribunal: "a_confirmar",
      autor: { nome: autor || "Autor a identificar" },
      reus: [{ nome: reu || "Outra parte a identificar", tipo: "empresa_privada" }],
      fatos: fatos.trim() ? [{ id: "f1", texto: fatos.trim(), provaIds: [] }] : [],
      provas: [],
      pedidos: [
        ...(centavos(valorPago) > 0
          ? [{ id: "ped1", tipo: "restituicao" as const, descricao: "devolução do valor pago", valorCentavos: centavos(valorPago) }]
          : []),
        ...(centavos(valorMoral) > 0
          ? [{ id: "ped2", tipo: "danos_morais" as const, descricao: "indenização decidida por quem assina", valorCentavos: centavos(valorMoral) }]
          : []),
      ],
      decisoes: [],
      precisaPericiaComplexa: false,
      consentimentos: [
        {
          concedido: consentimento,
          texto: "Uso dos dados informados para montar meu documento e me orientar.",
          versaoTexto: "v1",
          finalidade: "uso_do_caso",
        },
        ...(consentimentoLead
          ? [{
              concedido: true,
              texto: "Autorizo o encaminhamento do meu caso para advogado do NexJud.",
              versaoTexto: "v1",
              finalidade: "encaminhamento_advogado" as const,
            }]
          : []),
      ],
      retencao: { excluirAposDias: 90 },
    };
  }, [porta, tipo, autor, reu, fatos, valorPago, valorMoral, consentimento, consentimentoLead]);

  const smCentavos = Math.round(parseFloat(salarioMinimo.replace(/\./g, "").replace(",", ".")) * 100) || 0;
  const triagem = triagemJec(pacote, {
    valorCentavos: smCentavos,
    fonteOficial: smCentavos > 0 ? "valor confirmado pelo usuário em fonte oficial" : "",
    consultadoEm: new Date().toISOString().slice(0, 10),
  });
  const pendencias = checklistProvas(pacote);
  const placar = placarPorPedido(pacote);

  async function gerarEAprovar() {
    if (!consentimento) { setErros(["É preciso autorizar o uso dos dados para montar o documento."]); return; }
    const direito = TIPOS.find((t) => t.valor === tipo)?.direito ?? "";
    const texto = montarPeticao(pacote, { fatos: fatos.trim(), direito });
    const conferencia = conferirPeticao(texto, pacote);
    setDocumento(texto);
    if (!conferencia.aprovada) { setErros(conferencia.erros); setHashAprovado(""); return; }
    const { pacote: aprovado, erros: errosAprovacao } = await aprovarDocumento(
      pacote, texto, cidadao ? "cidadao" : "advogado",
    );
    setErros(errosAprovacao);
    setHashAprovado(aprovado.aprovacao?.hashDocumento ?? "");
    if (cidadao && aprovado.aprovacao?.hashDocumento) {
      trackSeuDireitoFunnel("document_generated", tipo);
      if (consentimentoLead) trackSeuDireitoFunnel("lead_consented", tipo);
    }
  }

  function baixarDocumento() {
    if (cidadao) trackSeuDireitoFunnel("document_downloaded", tipo);
    const blob = new Blob([documento], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "peticao-pequenas-causas.txt"; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main style={{ maxWidth: 860, margin: "0 auto", padding: 24, lineHeight: 1.55 }}>
      <h1>{cidadao ? "Pequenas Causas — Seu Direito" : "Pequenas Causas — NexJud"}</h1>
      <p>
        {cidadao
          ? "A gente organiza o seu caso, monta o documento e explica o caminho. A decisão de protocolar é sua."
          : "Seu cliente conta o caso, você revisa e aprova o documento do seu processo antes de assinar e protocolar."}
      </p>
      <p role="note">
        <strong>Aviso:</strong> ferramenta de informação e automação de redação. Não é advocacia, não promete
        resultado e não substitui advogado ou Defensoria Pública.{" "}
        {cidadao
          ? "No Juizado Especial Cível, até 20 salários mínimos você pode entrar sem advogado; recurso exige advogado."
          : "Quem assina e responde pela peça é o advogado."}
      </p>

      <label>Tipo de caso{" "}
        <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoCaso)}>
          {TIPOS.map((t) => <option key={t.valor} value={t.valor}>{t.rotulo}</option>)}
        </select>
      </label>
      <p><label>Seu nome completo <input value={autor} onChange={(e) => setAutor(e.target.value)} /></label></p>
      <p><label>Empresa ou pessoa do outro lado <input value={reu} onChange={(e) => setReu(e.target.value)} /></label></p>
      <p>
        <label>O que aconteceu, em ordem e com datas<br />
          <textarea rows={6} style={{ width: "100%" }} value={fatos} onChange={(e) => setFatos(e.target.value)}
            placeholder="Ex.: Em 02/11/2026 comprei... Em 20/11/2026 o prazo venceu..." />
        </label>
      </p>
      <p><label>Valor pago / prejuízo (R$) <input inputMode="decimal" value={valorPago} onChange={(e) => setValorPago(e.target.value)} /></label></p>
      <p>
        <label>Indenização por transtorno, se você decidir pedir (R$){" "}
          <input inputMode="decimal" value={valorMoral} onChange={(e) => setValorMoral(e.target.value)} />
        </label><br />
        <small>Esse valor é decisão sua{cidadao ? "" : " e do seu cliente"}. A ferramenta não sugere número.</small>
      </p>
      <p>
        <label>Salário mínimo vigente confirmado em fonte oficial (R$){" "}
          <input inputMode="decimal" value={salarioMinimo} onChange={(e) => setSalarioMinimo(e.target.value)} />
        </label><br />
        <small>Confira em gov.br. Sem esse valor confirmado, a triagem não calcula o teto.</small>
      </p>

      <section aria-label="Triagem">
        <h2>Triagem do Juizado</h2>
        {triagem.desfecho === "cabe_sem_advogado" && <p>✅ Pelo valor e pelo tipo, cabe no Juizado Especial Cível sem advogado.</p>}
        {triagem.desfecho === "cabe_com_advogado" && <p>⚠️ {triagem.motivo}. {cidadao ? "Podemos te encaminhar para um advogado, com sua autorização." : ""}</p>}
        {triagem.desfecho === "nao_cabe_jec" && <p>⚠️ Não cabe neste caminho: {triagem.motivo}. Caminho indicado: {triagem.encaminhamento}.</p>}
        {triagem.desfecho === "falta_informacao" && <ul>{triagem.perguntas.map((q) => <li key={q}>{q}</li>)}</ul>}
        <ul>{triagem.alertas.map((a) => <li key={a}>{a}</li>)}</ul>
      </section>

      {pendencias.length > 0 && (
        <section aria-label="Checklist"><h2>Checklist do que falta</h2>
          <ul>{pendencias.map((p) => <li key={p}>{p}</li>)}</ul>
        </section>
      )}

      {!cidadao && (
        <section aria-label="Placar">
          <h2>Decisões parecidas por pedido</h2>
          {placar.every((p) => p.favoraveis.length + p.contrarias.length + p.mistas.length === 0)
            ? <p>Nenhuma decisão registrada ainda neste rascunho. Consulte o DNA do Juiz / placar da vara por tese do seu processo antes de fechar a tese — número só com julgados e link.</p>
            : placar.map((p) => (
                <p key={p.pedidoId}>{p.pedidoId}: {p.favoraveis.length} favoráveis, {p.contrarias.length} contrárias, {p.mistas.length} mistas (com link no documento).</p>
              ))}
        </section>
      )}

      <p><label><input type="checkbox" checked={consentimento} onChange={(e) => setConsentimento(e.target.checked)} />{" "}
        Autorizo o uso dos dados informados para montar meu documento e me orientar.</label></p>
      {cidadao && (
        <p><label><input type="checkbox" checked={consentimentoLead} onChange={(e) => setConsentimentoLead(e.target.checked)} />{" "}
          Se meu caso precisar de advogado, autorizo o encaminhamento para advogado do NexJud.</label></p>
      )}

      <button type="button" onClick={gerarEAprovar}>
        {cidadao ? "Montar meu documento" : "Montar e aprovar para revisão"}
      </button>

      {erros.length > 0 && (
        <section aria-label="Conferência"><h2>Conferência recusou</h2>
          <ul>{erros.map((e) => <li key={e}>{e}</li>)}</ul>
          <p>Corrija e gere de novo. Nada é entregue com valor, data ou citação fora do seu caso.</p>
        </section>
      )}

      {documento && (
        <section aria-label="Documento">
          <h2>Seu documento</h2>
          {hashAprovado
            ? <p>✅ Aprovado para esta versão exata (hash {hashAprovado.slice(0, 12)}…). Se mudar qualquer coisa, aprove de novo.</p>
            : <p>⚠️ Ainda não aprovado: resolva a conferência acima.</p>}
          <pre style={{ whiteSpace: "pre-wrap", border: "1px solid #ccc", padding: 16 }}>{documento}</pre>
          <button type="button" onClick={baixarDocumento}>Baixar documento</button>{" "}
          <button type="button" onClick={() => window.print()}>Imprimir / salvar em PDF</button>
          <h2>{cidadao ? "E agora? A decisão é sua" : "Protocolo"}</h2>
          <ol>{orientacaoProtocolo(pacote).map((passo) => <li key={passo}>{passo}</li>)}</ol>
        </section>
      )}
    </main>
  );
}
