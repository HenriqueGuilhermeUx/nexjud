import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';

import type {
  CasoPequenasCausas,
  ResultadoConferencia,
  ResultadoTriagem,
  TipoCaso,
} from './src/logic';
import {
  checklistProvas,
  conferirDocumento,
  formatarCentavos,
  montarDocumento,
  parseValorParaCentavos,
  rotuloTipo,
  triarCaso,
} from './src/logic';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

/**
 * Seu Direito by NexJud — app do cidadão (grátis).
 * IA jurídica gratuita + módulo Pequenas Causas até a "porta de saída":
 * o app informa, organiza e monta o documento; quem decide e protocola
 * é a própria pessoa. Nunca promete resultado.
 */

const API_URL = 'https://zoruralbsxrbsaicihzu.supabase.co/functions/v1/seu-direito';
// Chave anon pública do Supabase (a mesma já embutida no app Companion).
// Ela só identifica o projeto; limites e anti-abuso são do servidor.
const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpvcnVyYWxic3hyYnNhaWNpaHp1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1OTIwMTgsImV4cCI6MjA5NTE2ODAxOH0.nJvwaa_QIYWNKUkL18WHz3fBkS8O6TU3nELLjoauDMw';

const AVISO_LEGAL =
  'Esta IA informa e organiza — não é advogada e não substitui uma consulta jurídica. Não prometemos resultado, prazo certo ou valor de indenização.';

const CHAVE_ANONYMOUS_ID = 'seu-direito:anonymous_id';

const TOPICOS: Array<{ id: string; rotulo: string; exemplo: string }> = [
  { id: 'trabalho', rotulo: 'Trabalho', exemplo: 'Ex.: fui demitido e não recebi minhas verbas. O que a lei diz?' },
  { id: 'consumidor', rotulo: 'Consumidor', exemplo: 'Ex.: comprei um produto com defeito e a loja não troca. Quais são meus direitos?' },
  { id: 'familia', rotulo: 'Família', exemplo: 'Ex.: como funciona a pensão alimentícia para meu filho?' },
  { id: 'inss', rotulo: 'INSS', exemplo: 'Ex.: meu benefício foi negado pelo INSS. O que posso fazer?' },
  { id: 'dividas', rotulo: 'Dívidas', exemplo: 'Ex.: meu nome foi negativado por uma dívida que já paguei. E agora?' },
  { id: 'transito', rotulo: 'Trânsito', exemplo: 'Ex.: recebi uma multa que acho injusta. Como recorro?' },
];

const TIPOS_CASO: TipoCaso[] = ['compra', 'cobranca', 'voo', 'servico'];

interface StatusLimite {
  limite: number;
  usadas: number;
  restantes: number;
  registrado: boolean;
}

interface Fonte {
  type?: string;
  ref?: string;
  url?: string;
}

interface RespostaPergunta {
  question_id?: string;
  answer?: {
    o_que_a_lei_diz?: string;
    o_que_significa?: string;
    proximos_passos?: string;
  };
  sources?: Fonte[];
  has_foundation?: boolean;
  topic?: string;
  sensitive?: boolean;
  needs_human?: boolean;
  reason?: string;
  needs_cnj?: boolean;
  message?: string;
  limit?: number;
  remaining_today?: number;
}

async function chamarApi(corpo: Record<string, unknown>): Promise<Record<string, unknown>> {
  const resposta = await fetch(API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    },
    body: JSON.stringify(corpo),
  });
  let dados: Record<string, unknown> = {};
  try {
    dados = (await resposta.json()) as Record<string, unknown>;
  } catch {
    dados = {};
  }
  if (!resposta.ok) {
    const erro = new Error(
      typeof dados.error === 'string' && dados.error !== ''
        ? dados.error
        : 'Não conseguimos falar com o servidor agora. Tente de novo em instantes.',
    ) as Error & { dados?: Record<string, unknown> };
    erro.dados = dados;
    throw erro;
  }
  return dados;
}

function gerarAnonymousId(): string {
  const aleatorio = () =>
    Math.floor(Math.random() * 0xffffffff)
      .toString(16)
      .padStart(8, '0');
  return `app-${Date.now().toString(36)}-${aleatorio()}${aleatorio()}`;
}

function emailPareceValido(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

async function abrirLink(url: string): Promise<void> {
  try {
    await Linking.openURL(url);
  } catch {
    // Se o aparelho não abrir, o endereço continua visível na tela para copiar.
  }
}

// ---------------------------------------------------------- peças de tela
function Botao(props: {
  titulo: string;
  onPress: () => void;
  desabilitado?: boolean;
  secundario?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: props.desabilitado === true }}
      disabled={props.desabilitado}
      onPress={props.onPress}
      style={({ pressed }) => [
        estilos.botao,
        props.secundario ? estilos.botaoSecundario : null,
        props.desabilitado ? estilos.botaoDesabilitado : null,
        pressed && !props.desabilitado ? estilos.botaoPressionado : null,
      ]}
    >
      <Text style={[estilos.botaoTexto, props.secundario ? estilos.botaoTextoSecundario : null]}>
        {props.titulo}
      </Text>
    </Pressable>
  );
}

function Campo(props: {
  rotulo: string;
  valor: string;
  onChangeText: (texto: string) => void;
  placeholder?: string;
  ajuda?: string;
  multiline?: boolean;
  teclado?: 'default' | 'email-address' | 'numeric' | 'decimal-pad' | 'phone-pad';
  autoCapitalize?: 'none' | 'sentences' | 'words';
}) {
  return (
    <View style={estilos.campoBloco}>
      <Text style={estilos.campoRotulo}>{props.rotulo}</Text>
      <TextInput
        accessibilityLabel={props.rotulo}
        value={props.valor}
        onChangeText={props.onChangeText}
        placeholder={props.placeholder}
        placeholderTextColor="#8A93A3"
        multiline={props.multiline}
        keyboardType={props.teclado ?? 'default'}
        autoCapitalize={props.autoCapitalize ?? 'sentences'}
        autoCorrect={false}
        style={[estilos.campo, props.multiline ? estilos.campoMultilinha : null]}
      />
      {props.ajuda ? <Text style={estilos.ajuda}>{props.ajuda}</Text> : null}
    </View>
  );
}

function CaixaSelecao(props: {
  texto: string;
  marcado: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: props.marcado }}
      onPress={props.onPress}
      style={estilos.caixaSelecaoLinha}
    >
      <View style={[estilos.caixaSelecao, props.marcado ? estilos.caixaSelecaoMarcada : null]}>
        <Text style={estilos.caixaSelecaoMarca}>{props.marcado ? '✓' : ''}</Text>
      </View>
      <Text style={estilos.caixaSelecaoTexto}>{props.texto}</Text>
    </Pressable>
  );
}

function Cartao(props: { titulo?: string; children: React.ReactNode }) {
  return (
    <View style={estilos.cartao}>
      {props.titulo ? <Text style={estilos.cartaoTitulo}>{props.titulo}</Text> : null}
      {props.children}
    </View>
  );
}

function AvisoLegal() {
  return (
    <View style={estilos.aviso}>
      <Text style={estilos.avisoTexto}>{AVISO_LEGAL}</Text>
    </View>
  );
}

// ---------------------------------------------- formulário de lead consentido
function FormularioLead(props: {
  anonymousId: string;
  topico?: string;
  questionId?: string;
  introducao: string;
}) {
  const [nome, setNome] = useState('');
  const [contato, setContato] = useState('');
  const [regiao, setRegiao] = useState('');
  const [consentiu, setConsentiu] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [enviado, setEnviado] = useState(false);

  const enviar = async () => {
    setMensagem(null);
    if (nome.trim().length < 3) {
      setMensagem('Informe seu nome para o advogado saber com quem falar.');
      return;
    }
    if (contato.trim().length < 5) {
      setMensagem('Informe um telefone com DDD ou e-mail para contato.');
      return;
    }
    if (!consentiu) {
      setMensagem('Para enviar, marque que você consente em ser contatado.');
      return;
    }
    setEnviando(true);
    try {
      await chamarApi({
        action: 'lead',
        name: nome.trim(),
        contact: contato.trim(),
        topic: props.topico,
        region: regiao.trim() === '' ? undefined : regiao.trim(),
        question_id: props.questionId,
        consent: true,
        channel: 'app',
        anonymous_id: props.anonymousId,
      });
      setEnviado(true);
      setMensagem(
        'Pedido enviado. Um advogado parceiro pode entrar em contato. Isso não cria contrato nem promete resultado — você decide se quer seguir.',
      );
    } catch (e) {
      setMensagem(e instanceof Error ? e.message : 'Não foi possível enviar agora.');
    } finally {
      setEnviando(false);
    }
  };

  if (enviado) {
    return (
      <Cartao titulo="Pedido de contato enviado">
        <Text style={estilos.texto}>{mensagem}</Text>
        <Text style={estilos.texto}>
          Você continua podendo procurar a Defensoria Pública ou o Juizado por conta própria,
          quando quiser.
        </Text>
      </Cartao>
    );
  }

  return (
    <Cartao titulo="Quer falar com um advogado?">
      <Text style={estilos.texto}>{props.introducao}</Text>
      <Text style={estilos.texto}>
        Só enviamos seus dados se você preencher e consentir. Sem consentimento, nada é enviado.
        E a Defensoria Pública (grátis para quem não pode pagar) e o Juizado continuam abertos
        para você — veja a aba Ajuda.
      </Text>
      <Campo rotulo="Seu nome" valor={nome} onChangeText={setNome} placeholder="Nome completo" />
      <Campo
        rotulo="Telefone com DDD ou e-mail"
        valor={contato}
        onChangeText={setContato}
        placeholder="(11) 90000-0000 ou voce@email.com"
        autoCapitalize="none"
      />
      <Campo
        rotulo="Sua cidade/estado (opcional)"
        valor={regiao}
        onChangeText={setRegiao}
        placeholder="Ex.: Santos/SP"
      />
      <CaixaSelecao
        texto="Consinto que meus dados sejam enviados para um advogado parceiro NexJud entrar em contato comigo sobre este assunto."
        marcado={consentiu}
        onPress={() => setConsentiu(!consentiu)}
      />
      {mensagem ? <Text style={estilos.erro}>{mensagem}</Text> : null}
      <Botao
        titulo={enviando ? 'Enviando…' : 'Enviar pedido de contato'}
        onPress={enviar}
        desabilitado={enviando}
      />
    </Cartao>
  );
}

// ------------------------------------------------------------- aba Perguntar
function TelaPerguntar(props: {
  anonymousId: string;
  status: StatusLimite | null;
  aoAtualizarStatus: (status: StatusLimite) => void;
}) {
  const [topico, setTopico] = useState<string>('consumidor');
  const [pergunta, setPergunta] = useState('');
  const [perguntando, setPerguntando] = useState(false);
  const [resposta, setResposta] = useState<RespostaPergunta | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [mostrarLead, setMostrarLead] = useState(false);

  const [nomeCadastro, setNomeCadastro] = useState('');
  const [emailCadastro, setEmailCadastro] = useState('');
  const [consentiuCadastro, setConsentiuCadastro] = useState(false);
  const [cadastrando, setCadastrando] = useState(false);
  const [mensagemCadastro, setMensagemCadastro] = useState<string | null>(null);

  const restantes = props.status?.restantes;
  const limite = props.status?.limite ?? 3;
  const registrado = props.status?.registrado ?? false;
  const semPerguntas = restantes !== undefined && restantes <= 0;

  const atualizarContador = useCallback(
    (dados: Record<string, unknown>, registradoNovo?: boolean) => {
      const novoLimite = typeof dados.limit === 'number' ? dados.limit : limite;
      const novosRestantes =
        typeof dados.remaining_today === 'number' ? dados.remaining_today : (restantes ?? 0);
      props.aoAtualizarStatus({
        limite: novoLimite,
        usadas: Math.max(0, novoLimite - novosRestantes),
        restantes: novosRestantes,
        registrado: registradoNovo ?? registrado,
      });
    },
    [limite, restantes, registrado, props],
  );

  const perguntar = async () => {
    setErro(null);
    if (pergunta.trim().length < 10) {
      setErro('Conte um pouco mais: escreva sua pergunta com pelo menos algumas palavras.');
      return;
    }
    setPerguntando(true);
    setMostrarLead(false);
    try {
      const dados = await chamarApi({
        question: pergunta.trim(),
        topic: topico,
        channel: 'app',
        anonymous_id: props.anonymousId,
      });
      const resp = dados as RespostaPergunta;
      setResposta(resp);
      atualizarContador(dados);
      if (resp.needs_human || resp.sensitive) setMostrarLead(true);
    } catch (e) {
      const dadosErro = (e as Error & { dados?: Record<string, unknown> }).dados;
      if (dadosErro && typeof dadosErro.limit === 'number') {
        props.aoAtualizarStatus({
          limite: dadosErro.limit,
          usadas: dadosErro.limit,
          restantes: 0,
          registrado,
        });
      }
      setErro(e instanceof Error ? e.message : 'Não foi possível responder agora.');
    } finally {
      setPerguntando(false);
    }
  };

  const cadastrar = async () => {
    setMensagemCadastro(null);
    if (nomeCadastro.trim().length < 3) {
      setMensagemCadastro('Informe seu nome.');
      return;
    }
    if (!emailPareceValido(emailCadastro)) {
      setMensagemCadastro('Informe um e-mail válido.');
      return;
    }
    if (!consentiuCadastro) {
      setMensagemCadastro('Marque o consentimento para concluir o cadastro.');
      return;
    }
    setCadastrando(true);
    try {
      const dados = await chamarApi({
        action: 'register',
        name: nomeCadastro.trim(),
        email: emailCadastro.trim(),
        consent: true,
        channel: 'app',
        anonymous_id: props.anonymousId,
      });
      atualizarContador(dados, true);
      setMensagemCadastro('Cadastro feito! Agora são 6 perguntas por dia.');
    } catch (e) {
      setMensagemCadastro(e instanceof Error ? e.message : 'Não foi possível cadastrar agora.');
    } finally {
      setCadastrando(false);
    }
  };

  const topicoAtual = TOPICOS.find((t) => t.id === topico);

  return (
    <ScrollView contentContainerStyle={estilos.conteudo} keyboardShouldPersistTaps="handled">
      <Text style={estilos.titulo}>Pergunte sobre seus direitos</Text>
      <Text style={estilos.subtitulo}>
        Grátis: 3 perguntas por dia. Com cadastro simples (nome e e-mail), são 6 por dia.
      </Text>
      <AvisoLegal />

      <Cartao titulo="Suas perguntas de hoje">
        {props.status === null ? (
          <Text style={estilos.texto}>Consultando seu limite…</Text>
        ) : (
          <Text style={estilos.texto}>
            Restam <Text style={estilos.destaque}>{restantes}</Text> de {limite} perguntas hoje
            {registrado ? ' (cadastro feito)' : ''}.
          </Text>
        )}
      </Cartao>

      <Cartao titulo="1. Escolha o assunto">
        <View style={estilos.chips}>
          {TOPICOS.map((t) => (
            <Pressable
              key={t.id}
              accessibilityRole="button"
              accessibilityState={{ selected: topico === t.id }}
              onPress={() => setTopico(t.id)}
              style={[estilos.chip, topico === t.id ? estilos.chipSelecionado : null]}
            >
              <Text style={[estilos.chipTexto, topico === t.id ? estilos.chipTextoSelecionado : null]}>
                {t.rotulo}
              </Text>
            </Pressable>
          ))}
        </View>
      </Cartao>

      <Cartao titulo="2. Escreva sua pergunta">
        <Campo
          rotulo="Sua pergunta"
          valor={pergunta}
          onChangeText={setPergunta}
          placeholder={topicoAtual?.exemplo ?? 'Conte o que aconteceu…'}
          ajuda="Não envie senha, número de cartão ou foto de documento. Conte só o necessário."
          multiline
        />
        {erro ? <Text style={estilos.erro}>{erro}</Text> : null}
        {perguntando ? <ActivityIndicator color="#0B1F3A" style={estilos.indicador} /> : null}
        <Botao
          titulo={perguntando ? 'Pensando…' : 'Perguntar'}
          onPress={perguntar}
          desabilitado={perguntando || semPerguntas}
        />
        {semPerguntas ? (
          <Text style={estilos.ajuda}>
            Suas perguntas de hoje acabaram. {registrado
              ? 'Volte amanhã para perguntar de novo.'
              : 'Faça o cadastro abaixo para ganhar +3 hoje.'}
          </Text>
        ) : null}
      </Cartao>

      {resposta ? (
        <Cartao titulo="Resposta">
          {resposta.message ? <Text style={estilos.texto}>{resposta.message}</Text> : null}
          {resposta.needs_cnj ? (
            <Text style={estilos.texto}>
              Para acompanhar um processo específico, é preciso o número do processo (CNJ) e
              análise de um profissional. Aqui a gente explica o direito em geral.
            </Text>
          ) : null}
          {resposta.answer?.o_que_a_lei_diz ? (
            <View style={estilos.parteResposta}>
              <Text style={estilos.parteTitulo}>O que a lei diz</Text>
              <Text style={estilos.texto}>{resposta.answer.o_que_a_lei_diz}</Text>
            </View>
          ) : null}
          {resposta.answer?.o_que_significa ? (
            <View style={estilos.parteResposta}>
              <Text style={estilos.parteTitulo}>O que isso significa para você</Text>
              <Text style={estilos.texto}>{resposta.answer.o_que_significa}</Text>
            </View>
          ) : null}
          {resposta.answer?.proximos_passos ? (
            <View style={estilos.parteResposta}>
              <Text style={estilos.parteTitulo}>Próximos passos</Text>
              <Text style={estilos.texto}>{resposta.answer.proximos_passos}</Text>
            </View>
          ) : null}
          {resposta.has_foundation === false ? (
            <Text style={estilos.ajuda}>
              Atenção: não encontramos base segura para afirmar isso. Trate como orientação geral
              e confirme com um profissional ou na Defensoria.
            </Text>
          ) : null}
          {resposta.sources && resposta.sources.length > 0 ? (
            <View style={estilos.parteResposta}>
              <Text style={estilos.parteTitulo}>Fontes</Text>
              {resposta.sources.map((fonte, indice) => {
                const rotulo = fonte.ref ?? fonte.type ?? 'Fonte';
                return fonte.url ? (
                  <Pressable
                    key={`${rotulo}-${indice}`}
                    accessibilityRole="link"
                    onPress={() => abrirLink(fonte.url as string)}
                  >
                    <Text style={estilos.link}>
                      {rotulo} — {fonte.url}
                    </Text>
                  </Pressable>
                ) : (
                  <Text key={`${rotulo}-${indice}`} style={estilos.texto}>
                    {rotulo}
                  </Text>
                );
              })}
            </View>
          ) : null}
          <AvisoLegal />
        </Cartao>
      ) : null}

      {(semPerguntas || !registrado) && !registrado ? (
        <Cartao titulo="Cadastro grátis: +3 perguntas por dia">
          <Text style={estilos.texto}>
            Nome e e-mail, sem senha. Você passa de 3 para 6 perguntas por dia.
          </Text>
          <Campo rotulo="Seu nome" valor={nomeCadastro} onChangeText={setNomeCadastro} placeholder="Nome completo" />
          <Campo
            rotulo="Seu e-mail"
            valor={emailCadastro}
            onChangeText={setEmailCadastro}
            placeholder="voce@email.com"
            teclado="email-address"
            autoCapitalize="none"
          />
          <CaixaSelecao
            texto="Consinto com o cadastro para usar o limite maior de perguntas e receber comunicações do Seu Direito by NexJud. Posso pedir para sair quando quiser."
            marcado={consentiuCadastro}
            onPress={() => setConsentiuCadastro(!consentiuCadastro)}
          />
          {mensagemCadastro ? <Text style={estilos.texto}>{mensagemCadastro}</Text> : null}
          <Botao
            titulo={cadastrando ? 'Cadastrando…' : 'Cadastrar e ganhar +3'}
            onPress={cadastrar}
            desabilitado={cadastrando}
          />
        </Cartao>
      ) : null}
      {registrado && mensagemCadastro ? (
        <Cartao>
          <Text style={estilos.texto}>{mensagemCadastro}</Text>
        </Cartao>
      ) : null}

      {mostrarLead ? (
        <FormularioLead
          anonymousId={props.anonymousId}
          topico={resposta?.topic ?? topico}
          questionId={resposta?.question_id}
          introducao={
            resposta?.reason ??
            'Este assunto pede um olhar humano. Se quiser, um advogado parceiro pode analisar seu caso.'
          }
        />
      ) : (
        <Cartao titulo="Prefere falar com um advogado?">
          <Text style={estilos.texto}>
            Você pode pedir contato a qualquer momento. Sem custo para pedir, sem compromisso de
            contratar.
          </Text>
          <Botao titulo="Quero falar com um advogado" onPress={() => setMostrarLead(true)} secundario />
        </Cartao>
      )}
    </ScrollView>
  );
}

// --------------------------------------------------- aba Pequenas Causas
function TelaPequenasCausas(props: { anonymousId: string }) {
  const [tipo, setTipo] = useState<TipoCaso | ''>('');
  const [nomeAutor, setNomeAutor] = useState('');
  const [documentoAutor, setDocumentoAutor] = useState('');
  const [cidadeAutor, setCidadeAutor] = useState('');
  const [nomeOutraParte, setNomeOutraParte] = useState('');
  const [documentoOutraParte, setDocumentoOutraParte] = useState('');
  const [enderecoOutraParte, setEnderecoOutraParte] = useState('');
  const [fatos, setFatos] = useState('');
  const [dataFato, setDataFato] = useState('');
  const [valorPagoTexto, setValorPagoTexto] = useState('');
  const [indenizacaoTexto, setIndenizacaoTexto] = useState('');
  const [salarioTexto, setSalarioTexto] = useState('');
  const [fonteSalario, setFonteSalario] = useState('');
  const [salarioConfirmado, setSalarioConfirmado] = useState(false);
  const [precisaPericia, setPrecisaPericia] = useState(false);
  const [casoComplexo, setCasoComplexo] = useState(false);
  const [declarouVerdade, setDeclarouVerdade] = useState(false);
  const [entendeuDecisao, setEntendeuDecisao] = useState(false);
  const [provasMarcadas, setProvasMarcadas] = useState<Record<string, boolean>>({});
  const [triagem, setTriagem] = useState<ResultadoTriagem | null>(null);
  const [documento, setDocumento] = useState<string | null>(null);
  const [conferencia, setConferencia] = useState<ResultadoConferencia | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [mostrarLead, setMostrarLead] = useState(false);

  const checklist = useMemo(() => checklistProvas(tipo), [tipo]);

  const montarCaso = (): CasoPequenasCausas | null => {
    const valorPago =
      valorPagoTexto.trim() === '' ? null : parseValorParaCentavos(valorPagoTexto);
    if (valorPagoTexto.trim() !== '' && valorPago === null) {
      setErro('O valor pago ou cobrado não foi entendido. Escreva assim: 1.899,90');
      return null;
    }
    const indenizacao =
      indenizacaoTexto.trim() === '' ? null : parseValorParaCentavos(indenizacaoTexto);
    if (indenizacaoTexto.trim() !== '' && indenizacao === null) {
      setErro('O valor de indenização não foi entendido. Escreva assim: 2.000,00 — ou deixe em branco.');
      return null;
    }
    const salario = salarioTexto.trim() === '' ? null : parseValorParaCentavos(salarioTexto);
    if (salarioTexto.trim() !== '' && salario === null) {
      setErro('O salário mínimo não foi entendido. Escreva o valor confirmado, assim: 1.500,00');
      return null;
    }
    return {
      tipo,
      nomeAutor,
      documentoAutor,
      cidadeAutor,
      nomeOutraParte,
      documentoOutraParte,
      enderecoOutraParte,
      fatos,
      dataFato,
      valorPagoCentavos: valorPago,
      indenizacaoCentavos: indenizacao,
      salarioMinimoCentavos: salario,
      salarioMinimoConfirmadoFonteOficial: salarioConfirmado,
      fonteSalarioMinimo: fonteSalario,
      precisaPericia,
      casoComplexo,
    };
  };

  const fazerTriagem = () => {
    setErro(null);
    setDocumento(null);
    setConferencia(null);
    const caso = montarCaso();
    if (!caso) return;
    const resultado = triarCaso(caso);
    setTriagem(resultado);
    if (resultado.status === 'nao_cabe' || resultado.status === 'cabe_com_advogado') {
      setMostrarLead(true);
    }
  };

  const gerarDocumento = () => {
    setErro(null);
    if (!declarouVerdade || !entendeuDecisao) {
      setErro(
        'Antes de montar o documento, marque as duas declarações: informações verdadeiras e decisão de protocolar é sua.',
      );
      return;
    }
    const caso = montarCaso();
    if (!caso) return;
    const resultado = triarCaso(caso);
    setTriagem(resultado);
    if (resultado.status === 'falta_informacao') {
      setErro('Ainda falta informação (veja a triagem acima). Complete e tente de novo.');
      return;
    }
    if (resultado.status === 'nao_cabe') {
      setErro(
        'Este caso não cabe neste caminho simples, então não montamos o documento aqui. Veja as opções de encaminhamento abaixo.',
      );
      setMostrarLead(true);
      return;
    }
    try {
      const texto = montarDocumento(caso);
      const conf = conferirDocumento(texto, caso);
      setDocumento(texto);
      setConferencia(conf);
      if (!conf.ok) {
        setErro(
          'A conferência encontrou algo fora do caso informado e recusou o documento. Corrija os pontos abaixo antes de compartilhar.',
        );
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível montar o documento.');
    }
  };

  const compartilharDocumento = async () => {
    if (!documento || !conferencia?.ok) return;
    try {
      await Share.share({
        title: 'Documento — Pequenas Causas (Seu Direito by NexJud)',
        message: documento,
      });
    } catch {
      setErro('Não foi possível abrir o compartilhamento. Você pode selecionar o texto e copiar.');
    }
  };

  return (
    <ScrollView contentContainerStyle={estilos.conteudo} keyboardShouldPersistTaps="handled">
      <Text style={estilos.titulo}>Pequenas Causas</Text>
      <Text style={estilos.subtitulo}>
        Piloto no Tribunal de Justiça de São Paulo (TJSP), para 4 tipos de problema de consumo.
        A gente ajuda a organizar e montar o documento — quem decide e protocola é você, sem
        login, senha ou certificado pelo app.
      </Text>
      <AvisoLegal />
      <Cartao titulo="Como funciona">
        <Text style={estilos.texto}>1. Você conta o caso e faz a triagem (cabe no Juizado?).</Text>
        <Text style={estilos.texto}>2. Você junta as provas da lista.</Text>
        <Text style={estilos.texto}>3. O app monta o documento só com o que você informou.</Text>
        <Text style={estilos.texto}>
          4. Você confere, compartilha/copia e protocola por conta própria, se decidir.
        </Text>
        <Text style={estilos.texto}>
          Até 20 salários mínimos, dá para ir ao Juizado Especial sem advogado. Acima disso, ou em
          caso complexo/com perícia, o caminho é advogado ou Defensoria — a gente mostra, não
          esconde.
        </Text>
      </Cartao>

      <Cartao titulo="1. Tipo do problema">
        {TIPOS_CASO.map((t) => (
          <Pressable
            key={t}
            accessibilityRole="button"
            accessibilityState={{ selected: tipo === t }}
            onPress={() => {
              setTipo(t);
              setProvasMarcadas({});
            }}
            style={[estilos.opcao, tipo === t ? estilos.opcaoSelecionada : null]}
          >
            <Text style={[estilos.opcaoTexto, tipo === t ? estilos.opcaoTextoSelecionado : null]}>
              {rotuloTipo(t)}
            </Text>
          </Pressable>
        ))}
      </Cartao>

      <Cartao titulo="2. Você e a outra parte">
        <Campo rotulo="Seu nome completo" valor={nomeAutor} onChangeText={setNomeAutor} placeholder="Como está no seu documento" />
        <Campo
          rotulo="Seu CPF ou RG (opcional aqui)"
          valor={documentoAutor}
          onChangeText={setDocumentoAutor}
          placeholder="Só entra no documento que você compartilhar"
          autoCapitalize="none"
        />
        <Campo rotulo="Sua cidade/estado" valor={cidadeAutor} onChangeText={setCidadeAutor} placeholder="Ex.: Santos/SP" />
        <Campo
          rotulo="Nome da empresa ou pessoa do outro lado"
          valor={nomeOutraParte}
          onChangeText={setNomeOutraParte}
          placeholder="Ex.: Loja Exemplo LTDA"
        />
        <Campo
          rotulo="CNPJ ou CPF da outra parte (se souber)"
          valor={documentoOutraParte}
          onChangeText={setDocumentoOutraParte}
          placeholder="Opcional, ajuda a identificar"
          autoCapitalize="none"
        />
        <Campo
          rotulo="Endereço da outra parte (se souber)"
          valor={enderecoOutraParte}
          onChangeText={setEnderecoOutraParte}
          placeholder="Opcional"
        />
      </Cartao>

      <Cartao titulo="3. O que aconteceu">
        <Campo
          rotulo="Conte os fatos, com suas palavras"
          valor={fatos}
          onChangeText={setFatos}
          placeholder="O que você comprou/contratou, o que deu errado, o que você tentou resolver e o que a empresa respondeu…"
          ajuda="Escreva só fatos verdadeiros. Não invente valor nem data: o documento é conferido contra o que você informou aqui."
          multiline
        />
        <Campo
          rotulo="Data principal do fato (dia/mês/ano)"
          valor={dataFato}
          onChangeText={setDataFato}
          placeholder="Ex.: 10/01/2026"
          autoCapitalize="none"
        />
        <Campo
          rotulo="Valor pago ou cobrado (R$)"
          valor={valorPagoTexto}
          onChangeText={setValorPagoTexto}
          placeholder="Ex.: 1.899,90"
          teclado="decimal-pad"
          autoCapitalize="none"
        />
        <Campo
          rotulo="Indenização que VOCÊ decidiu pedir (R$, opcional)"
          valor={indenizacaoTexto}
          onChangeText={setIndenizacaoTexto}
          placeholder="Deixe em branco se não quiser pedir"
          ajuda="A gente não sugere número. Pedir indenização é decisão sua, e quem decide o valor final é o juiz. Sem promessa de receber."
          teclado="decimal-pad"
          autoCapitalize="none"
        />
      </Cartao>

      <Cartao titulo="4. Salário mínimo confirmado">
        <Text style={estilos.texto}>
          O teto do Juizado é calculado em salários mínimos. Confira o valor vigente numa fonte
          oficial (gov.br) e informe aqui. Sem confirmação, a triagem não conclui — a gente não
          chuta esse número.
        </Text>
        <Pressable accessibilityRole="link" onPress={() => abrirLink('https://www.gov.br/')}>
          <Text style={estilos.link}>Abrir o gov.br para confirmar — https://www.gov.br/</Text>
        </Pressable>
        <Campo
          rotulo="Salário mínimo vigente (R$)"
          valor={salarioTexto}
          onChangeText={setSalarioTexto}
          placeholder="Valor que você confirmou"
          teclado="decimal-pad"
          autoCapitalize="none"
        />
        <Campo
          rotulo="Onde você confirmou (fonte oficial)"
          valor={fonteSalario}
          onChangeText={setFonteSalario}
          placeholder="Ex.: gov.br — página do salário mínimo"
        />
        <CaixaSelecao
          texto="Confirmo que conferi esse valor em fonte oficial."
          marcado={salarioConfirmado}
          onPress={() => setSalarioConfirmado(!salarioConfirmado)}
        />
      </Cartao>

      <Cartao titulo="5. O caso é simples?">
        <CaixaSelecao
          texto="O caso precisa de perícia (exame técnico, laudo de especialista)."
          marcado={precisaPericia}
          onPress={() => setPrecisaPericia(!precisaPericia)}
        />
        <CaixaSelecao
          texto="O caso é complexo (muitas pessoas envolvidas, discussão técnica difícil)."
          marcado={casoComplexo}
          onPress={() => setCasoComplexo(!casoComplexo)}
        />
        <Text style={estilos.ajuda}>
          Se marcar alguma, a triagem encaminha para advogado/Defensoria em vez de montar o
          documento aqui.
        </Text>
      </Cartao>

      {erro ? <Text style={estilos.erro}>{erro}</Text> : null}
      <Botao titulo="Fazer a triagem" onPress={fazerTriagem} />

      {triagem ? (
        <Cartao titulo={`Triagem: ${triagem.titulo}`}>
          {triagem.totalCentavos !== null ? (
            <Text style={estilos.texto}>
              Total do pedido: <Text style={estilos.destaque}>{formatarCentavos(triagem.totalCentavos)}</Text>
            </Text>
          ) : null}
          {triagem.tetoSemAdvogadoCentavos !== null ? (
            <Text style={estilos.texto}>
              Teto sem advogado (20 salários): {formatarCentavos(triagem.tetoSemAdvogadoCentavos)}
            </Text>
          ) : null}
          {triagem.tetoComAdvogadoCentavos !== null ? (
            <Text style={estilos.texto}>
              Teto com advogado (40 salários): {formatarCentavos(triagem.tetoComAdvogadoCentavos)}
            </Text>
          ) : null}
          {triagem.motivos.map((motivo, indice) => (
            <Text key={indice} style={estilos.texto}>
              • {motivo}
            </Text>
          ))}
        </Cartao>
      ) : null}

      <Cartao titulo="6. Checklist de provas">
        <Text style={estilos.texto}>
          Junte o que tiver (foto legível ou PDF). Marcar aqui é só organização — quem avalia a
          prova é o juiz.
        </Text>
        {checklist.map((item) => (
          <CaixaSelecao
            key={item}
            texto={item}
            marcado={provasMarcadas[item] === true}
            onPress={() =>
              setProvasMarcadas({ ...provasMarcadas, [item]: !(provasMarcadas[item] === true) })
            }
          />
        ))}
      </Cartao>

      <Cartao titulo="7. Montar o documento">
        <CaixaSelecao
          texto="Declaro que as informações que escrevi são verdadeiras."
          marcado={declarouVerdade}
          onPress={() => setDeclarouVerdade(!declarouVerdade)}
        />
        <CaixaSelecao
          texto="Entendo que o app só organiza e monta o rascunho. A decisão de protocolar é minha, e não há promessa de resultado."
          marcado={entendeuDecisao}
          onPress={() => setEntendeuDecisao(!entendeuDecisao)}
        />
        <Botao titulo="Montar documento" onPress={gerarDocumento} />
        {conferencia && !conferencia.ok ? (
          <View style={estilos.parteResposta}>
            <Text style={estilos.parteTitulo}>Conferência recusou o documento</Text>
            {conferencia.problemas.map((problema, indice) => (
              <Text key={indice} style={estilos.erro}>
                • {problema}
              </Text>
            ))}
          </View>
        ) : null}
        {documento && conferencia?.ok ? (
          <View style={estilos.parteResposta}>
            <Text style={estilos.parteTitulo}>Documento montado e conferido</Text>
            <Text style={estilos.ajuda}>
              Confira cada linha, complete os campos entre [colchetes] e só compartilhe se estiver
              tudo certo. Você também pode selecionar o texto para copiar.
            </Text>
            <View style={estilos.documentoCaixa}>
              <Text selectable style={estilos.documentoTexto}>
                {documento}
              </Text>
            </View>
            <Botao titulo="Compartilhar / copiar documento" onPress={compartilharDocumento} />
          </View>
        ) : null}
      </Cartao>

      <Cartao titulo="8. Como protocolar (passo a passo)">
        <Text style={estilos.texto}>
          1. Confira o documento e complete os [colchetes] (cidade/comarca, endereço, contato).
        </Text>
        <Text style={estilos.texto}>
          2. Separe as provas do checklist em arquivos legíveis (PDF ou foto nítida).
        </Text>
        <Text style={estilos.texto}>
          3. No site do TJSP, procure o Juizado Especial Cível da sua cidade e o peticionamento
          eletrônico do cidadão. Confirme lá as regras atuais — elas podem mudar.
        </Text>
        <Pressable accessibilityRole="link" onPress={() => abrirLink('https://www.tjsp.jus.br/')}>
          <Text style={estilos.link}>Site do TJSP — https://www.tjsp.jus.br/</Text>
        </Pressable>
        <Text style={estilos.texto}>
          4. Envie a petição e as provas pelos canais oficiais do tribunal, com seus próprios
          dados. O app não entra com seu login, não pede sua senha nem seu certificado, e não
          clica por você.
        </Text>
        <Text style={estilos.texto}>
          5. Guarde o número do processo e acompanhe pelo site do TJSP. Se marcarem audiência,
          compareça com seus documentos originais.
        </Text>
        <Text style={estilos.texto}>
          A decisão de protocolar é sua. Se ficar em dúvida em qualquer passo, procure a
          Defensoria Pública ou um advogado antes de enviar.
        </Text>
      </Cartao>

      {mostrarLead ? (
        <FormularioLead
          anonymousId={props.anonymousId}
          topico="consumidor"
          introducao="Pela triagem, este caso pede advogado (acima de 20 salários, acima do teto ou complexo/com perícia). Se quiser e consentir, um advogado parceiro NexJud pode analisar."
        />
      ) : (
        <Cartao titulo="Quer ajuda de um advogado mesmo assim?">
          <Text style={estilos.texto}>
            Você pode pedir contato quando quiser — e a Defensoria/Juizado continuam abertos.
          </Text>
          <Botao titulo="Quero falar com um advogado" onPress={() => setMostrarLead(true)} secundario />
        </Cartao>
      )}
    </ScrollView>
  );
}

// --------------------------------------------------------------- aba Ajuda
function TelaAjuda() {
  return (
    <ScrollView contentContainerStyle={estilos.conteudo}>
      <Text style={estilos.titulo}>Ajuda</Text>
      <AvisoLegal />

      <Cartao titulo="O que este app faz — e o que não faz">
        <Text style={estilos.texto}>
          Faz: explica direitos em linguagem simples (trabalho, consumidor, família, INSS, dívidas
          e trânsito), organiza seu caso de Pequenas Causas e monta um rascunho de documento com
          os dados que você informou.
        </Text>
        <Text style={estilos.texto}>
          Não faz: não é advogado, não protocola por você, não pede sua senha ou certificado, não
          promete resultado, prazo certo ou valor de indenização.
        </Text>
      </Cartao>

      <Cartao titulo="Defensoria Pública e Juizado">
        <Text style={estilos.texto}>
          Defensoria Pública: atendimento jurídico grátis para quem não pode pagar advogado. Em
          São Paulo, procure a Defensoria Pública do Estado de São Paulo.
        </Text>
        <Pressable
          accessibilityRole="link"
          onPress={() => abrirLink('https://www.defensoria.sp.def.br/')}
        >
          <Text style={estilos.link}>
            Defensoria SP — https://www.defensoria.sp.def.br/
          </Text>
        </Pressable>
        <Text style={estilos.texto}>
          Juizado Especial Cível: para causas de até 40 salários mínimos; até 20, sem precisar de
          advogado. No piloto deste app, o caminho descrito é o do TJSP.
        </Text>
        <Pressable accessibilityRole="link" onPress={() => abrirLink('https://www.tjsp.jus.br/')}>
          <Text style={estilos.link}>TJSP — https://www.tjsp.jus.br/</Text>
        </Pressable>
        <Text style={estilos.texto}>
          Em emergência ou risco imediato, procure a polícia (190) ou o serviço de emergência da
          sua cidade. Este app não atende urgências.
        </Text>
      </Cartao>

      <Cartao titulo="Privacidade, em resumo">
        <Text style={estilos.texto}>
          • Criamos um código anônimo guardado só no seu aparelho para contar suas perguntas do
          dia. Ele não é seu nome nem seu CPF.
        </Text>
        <Text style={estilos.texto}>
          • Sua pergunta é enviada ao nosso servidor para gerar a resposta. Não envie senha, cartão
          ou foto de documento.
        </Text>
        <Text style={estilos.texto}>
          • Cadastro (nome e e-mail) e pedido de contato com advogado só são enviados se você
          preencher e marcar o consentimento.
        </Text>
        <Text style={estilos.texto}>
          • O formulário de Pequenas Causas fica no seu aparelho: o documento é montado aqui e só
          sai se você compartilhar.
        </Text>
        <Text style={estilos.texto}>
          Você pode pedir a exclusão dos seus dados de cadastro/contato pelos canais oficiais da
          NexJud.
        </Text>
      </Cartao>

      <Cartao titulo="Sobre">
        <Text style={estilos.texto}>
          Seu Direito by NexJud — informação jurídica gratuita para o cidadão, feita pela NexJud.
          Versão 1.0.0.
        </Text>
        <Text style={estilos.texto}>
          Limites honestos desta versão: Pequenas Causas é piloto no TJSP e cobre 4 tipos de
          problema de consumo; a resposta da IA é orientação geral e pode não servir para o seu
          caso concreto; confira sempre as regras atuais nos sites oficiais.
        </Text>
      </Cartao>
    </ScrollView>
  );
}

// --------------------------------------------------------------------- raiz
type Aba = 'perguntar' | 'pequenas' | 'ajuda';

export default function App() {
  const [aba, setAba] = useState<Aba>('perguntar');
  const [anonymousId, setAnonymousId] = useState<string>('');
  const [status, setStatus] = useState<StatusLimite | null>(null);

  useEffect(() => {
    let ativo = true;
    (async () => {
      try {
        let id = await AsyncStorage.getItem(CHAVE_ANONYMOUS_ID);
        if (!id) {
          id = gerarAnonymousId();
          await AsyncStorage.setItem(CHAVE_ANONYMOUS_ID, id);
        }
        if (!ativo) return;
        setAnonymousId(id);
        try {
          const dados = await chamarApi({ action: 'status', anonymous_id: id });
          if (!ativo) return;
          const limite = typeof dados.limit === 'number' ? dados.limit : 3;
          const restantes =
            typeof dados.remaining_today === 'number' ? dados.remaining_today : limite;
          setStatus({
            limite,
            usadas: typeof dados.used === 'number' ? dados.used : Math.max(0, limite - restantes),
            restantes,
            registrado: dados.registered === true || limite > 3,
          });
        } catch {
          // Sem rede, o app continua utilizável; o contador aparece ao perguntar.
          if (ativo) setStatus(null);
        }
      } finally {
        SplashScreen.hideAsync().catch(() => undefined);
      }
    })();
    return () => {
      ativo = false;
    };
  }, []);

  const abas: Array<{ id: Aba; rotulo: string }> = [
    { id: 'perguntar', rotulo: 'Perguntar' },
    { id: 'pequenas', rotulo: 'Pequenas Causas' },
    { id: 'ajuda', rotulo: 'Ajuda' },
  ];

  return (
    <SafeAreaView style={estilos.raiz}>
      <StatusBar style="light" backgroundColor="#0B1F3A" />
      <View style={estilos.cabecalho}>
        <Text style={estilos.cabecalhoTitulo}>Seu Direito</Text>
        <Text style={estilos.cabecalhoSubtitulo}>by NexJud — grátis para o cidadão</Text>
      </View>
      <KeyboardAvoidingView
        style={estilos.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={estilos.flex}>
          {aba === 'perguntar' ? (
            <TelaPerguntar
              anonymousId={anonymousId}
              status={status}
              aoAtualizarStatus={setStatus}
            />
          ) : null}
          {aba === 'pequenas' ? <TelaPequenasCausas anonymousId={anonymousId} /> : null}
          {aba === 'ajuda' ? <TelaAjuda /> : null}
        </View>
      </KeyboardAvoidingView>
      <View style={estilos.barraAbas}>
        {abas.map((item) => (
          <Pressable
            key={item.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: aba === item.id }}
            onPress={() => setAba(item.id)}
            style={[estilos.abaBotao, aba === item.id ? estilos.abaBotaoSelecionado : null]}
          >
            <Text style={[estilos.abaTexto, aba === item.id ? estilos.abaTextoSelecionado : null]}>
              {item.rotulo}
            </Text>
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}

const estilos = StyleSheet.create({
  raiz: { flex: 1, backgroundColor: '#F7F5EF' },
  flex: { flex: 1 },
  cabecalho: {
    backgroundColor: '#0B1F3A',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 14,
  },
  cabecalhoTitulo: { color: '#FFFFFF', fontSize: 26, fontWeight: '700' },
  cabecalhoSubtitulo: { color: '#E3C565', fontSize: 15, marginTop: 2 },
  conteudo: { padding: 16, paddingBottom: 32, gap: 14 },
  titulo: { fontSize: 24, fontWeight: '700', color: '#0B1F3A' },
  subtitulo: { fontSize: 16, lineHeight: 23, color: '#33415C' },
  texto: { fontSize: 16, lineHeight: 23, color: '#1F2937', marginBottom: 8 },
  destaque: { fontWeight: '700', color: '#0B1F3A' },
  ajuda: { fontSize: 14, lineHeight: 20, color: '#5B6577', marginTop: 6 },
  erro: { fontSize: 15, lineHeight: 21, color: '#B42318', marginVertical: 6 },
  link: {
    fontSize: 15,
    lineHeight: 22,
    color: '#0B4F9E',
    textDecorationLine: 'underline',
    marginVertical: 4,
  },
  aviso: {
    backgroundColor: '#FFF4D6',
    borderColor: '#C9A227',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  avisoTexto: { fontSize: 15, lineHeight: 21, color: '#5C4A08' },
  cartao: {
    backgroundColor: '#FFFFFF',
    borderColor: '#E2E0D8',
    borderWidth: 1,
    borderRadius: 14,
    padding: 16,
  },
  cartaoTitulo: { fontSize: 18, fontWeight: '700', color: '#0B1F3A', marginBottom: 10 },
  campoBloco: { marginBottom: 12 },
  campoRotulo: { fontSize: 15, fontWeight: '600', color: '#0B1F3A', marginBottom: 6 },
  campo: {
    borderColor: '#B9C0CC',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 16,
    color: '#111827',
    backgroundColor: '#FFFFFF',
  },
  campoMultilinha: { minHeight: 110, textAlignVertical: 'top' },
  botao: {
    backgroundColor: '#0B1F3A',
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    marginTop: 8,
  },
  botaoSecundario: {
    backgroundColor: '#FFFFFF',
    borderColor: '#0B1F3A',
    borderWidth: 1.5,
  },
  botaoDesabilitado: { opacity: 0.45 },
  botaoPressionado: { opacity: 0.8 },
  botaoTexto: { color: '#FFFFFF', fontSize: 17, fontWeight: '700', textAlign: 'center' },
  botaoTextoSecundario: { color: '#0B1F3A' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderColor: '#B9C0CC',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
    backgroundColor: '#FFFFFF',
  },
  chipSelecionado: { backgroundColor: '#0B1F3A', borderColor: '#0B1F3A' },
  chipTexto: { fontSize: 15, color: '#33415C' },
  chipTextoSelecionado: { color: '#FFFFFF', fontWeight: '700' },
  opcao: {
    borderColor: '#B9C0CC',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    marginBottom: 8,
    backgroundColor: '#FFFFFF',
  },
  opcaoSelecionada: { backgroundColor: '#0B1F3A', borderColor: '#0B1F3A' },
  opcaoTexto: { fontSize: 16, color: '#1F2937' },
  opcaoTextoSelecionado: { color: '#FFFFFF', fontWeight: '700' },
  caixaSelecaoLinha: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginVertical: 7 },
  caixaSelecao: {
    width: 26,
    height: 26,
    borderRadius: 6,
    borderColor: '#0B1F3A',
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    marginTop: 1,
  },
  caixaSelecaoMarcada: { backgroundColor: '#0B1F3A' },
  caixaSelecaoMarca: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  caixaSelecaoTexto: { flex: 1, fontSize: 15, lineHeight: 21, color: '#1F2937' },
  parteResposta: { marginTop: 10 },
  parteTitulo: { fontSize: 16, fontWeight: '700', color: '#0B1F3A', marginBottom: 4 },
  indicador: { marginVertical: 8 },
  documentoCaixa: {
    backgroundColor: '#F7F5EF',
    borderColor: '#E2E0D8',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginVertical: 8,
  },
  documentoTexto: { fontSize: 14, lineHeight: 20, color: '#111827' },
  barraAbas: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderTopColor: '#E2E0D8',
    borderTopWidth: 1,
    padding: 8,
    gap: 8,
  },
  abaBotao: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  abaBotaoSelecionado: { backgroundColor: '#0B1F3A' },
  abaTexto: { fontSize: 15, fontWeight: '600', color: '#33415C', textAlign: 'center' },
  abaTextoSelecionado: { color: '#FFFFFF', fontWeight: '700' },
});
