import { useEffect, useMemo, useState } from "react"
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native"
import { StatusBar } from "expo-status-bar"
import * as ImagePicker from "expo-image-picker"
import * as DocumentPicker from "expo-document-picker"
import AsyncStorage from "@react-native-async-storage/async-storage"
import { DarkTheme, NavigationContainer } from "@react-navigation/native"
import { createNativeStackNavigator } from "@react-navigation/native-stack"
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs"
import { GestureHandlerRootView } from "react-native-gesture-handler"
import {
  ArrowRight, Bell, Brain, Briefcase, CalendarDays, Camera, CheckCircle2,
  ChevronRight, CircleAlert, Clock3, FilePlus2, FileSearch, FileText, Gavel,
  Home, Link as LinkIcon, ListTodo, LogOut, Mail, MapPin, MessageSquare, Mic, Plus,
  Scale, Search, Send, ShieldCheck, Sparkles, Upload, User, WandSparkles,
} from "lucide-react-native"
import type { Session } from "@supabase/supabase-js"
import { supabase } from "./src/lib/supabase"
import { TOOL_GROUPS } from "./src/toolCatalog"
import {
  FREE_DAILY_LIMIT,
  SEU_DIREITO_TOPICS,
  SeuDireitoLimitError,
  askQuestion,
  getAnonymousId,
  getRegisteredIdentity,
  getRemainingToday,
  saveRegisteredIdentity,
  submitLead,
} from "./src/services/seuDireito"
import type { SeuDireitoResult, SeuDireitoTopic } from "./src/services/seuDireito"

const Stack = createNativeStackNavigator()
const Tabs = createBottomTabNavigator()
const WEB_URL = "https://nexjudsolucoes.com.br"

const colors = {
  bg: "#080A10", card: "#111521", cardAlt: "#171C2B", border: "#293147",
  primary: "#4F7CFF", primarySoft: "#17254A", text: "#F8FAFC", muted: "#94A3B8",
  success: "#19C37D", warning: "#F59E0B", danger: "#EF4444",
}

type AgendaItem = {
  id: string
  title: string
  date: string
  type: "prazo" | "audiencia" | "tarefa"
  caseLabel?: string
  done?: boolean
}

const quickPrompts = [
  "Explique esta decisão e indique os próximos passos.",
  "Quais são os riscos e fragilidades deste caso?",
  "Pesquise jurisprudência favorável sobre este tema.",
  "Prepare perguntas para a próxima audiência.",
  "Crie a estrutura de uma contestação.",
  "Resuma os documentos e identifique provas faltantes.",
]

const pieceTypes = [
  "Petição inicial", "Contestação", "Réplica", "Recurso", "Manifestação",
  "Parecer jurídico", "Contrato", "Notificação extrajudicial", "Roteiro de audiência",
]

function Button({ label, onPress, secondary = false, disabled = false, icon }: any) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[secondary ? styles.secondaryButton : styles.button, disabled && styles.disabled]}>
      {icon}
      <Text style={secondary ? styles.secondaryButtonText : styles.buttonText}>{label}</Text>
    </Pressable>
  )
}

function ScreenTitle({ eyebrow, title, subtitle }: any) {
  return (
    <View style={{ gap: 5 }}>
      {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
      <Text style={styles.hero}>{title}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </View>
  )
}

function Loader({ label = "Carregando..." }: { label?: string }) {
  return (
    <SafeAreaView style={[styles.safe, styles.center]}>
      <ActivityIndicator color={colors.primary} size="large" />
      <Text style={[styles.muted, { marginTop: 12 }]}>{label}</Text>
    </SafeAreaView>
  )
}

async function getUserId() {
  const { data } = await supabase.auth.getUser()
  return data.user?.id || null
}

// App Review 5.1.1(i) / 5.1.2(i): no third-party AI processing on iOS
// before an informed, explicit, revocable opt-in for the signed-in user.
const IOS_AI_DISCLOSURE_VERSION = "openai-consent-v1"

async function confirmIosAiConsent(): Promise<boolean> {
  if (Platform.OS !== "ios") return true
  const uid = await getUserId()
  if (!uid) { Alert.alert("Sessão necessária", "Entre na sua conta para utilizar a inteligência artificial."); return false }
  const key = `nexjud-ios-ai-${IOS_AI_DISCLOSURE_VERSION}-${uid}`
  try {
    if (await AsyncStorage.getItem(key) === "allowed") return true
  } catch {
    Alert.alert("Armazenamento indisponível", "Não foi possível consultar a sua autorização. Nenhum dado será enviado à IA.")
    return false
  }
  return new Promise(resolve => {
    Alert.alert(
      "Autorizar compartilhamento com a OpenAI?",
      "Para gerar respostas e análises, a NexJud pode enviar à OpenAI (fornecedor externo de inteligência artificial) perguntas, histórico da conversa, conteúdo do caso selecionado, dados processuais e trechos de documentos relacionados. Essas informações podem conter dados pessoais seus e de clientes. O envio só ocorrerá se você permitir. Você pode revogar a autorização em Perfil > Privacidade e IA.",
      [
        { text: "Não permitir", style: "cancel", onPress: () => resolve(false) },
        { text: "Autorizo o envio", onPress: () => {
          void AsyncStorage.setItem(key, "allowed").then(() => resolve(true)).catch(() => {
            Alert.alert("Não foi possível registrar a autorização", "Nenhum dado será enviado à IA.")
            resolve(false)
          })
        } },
      ],
      { cancelable: false },
    )
  })
}

async function revokeIosAiConsent() {
  if (Platform.OS !== "ios") return
  const uid = await getUserId()
  if (!uid) return
  try {
    await AsyncStorage.removeItem(`nexjud-ios-ai-${IOS_AI_DISCLOSURE_VERSION}-${uid}`)
    Alert.alert("Autorização revogada", "A NexJud solicitará sua permissão novamente antes de enviar novos dados à OpenAI. Envios anteriores não são desfeitos por esta ação.")
  } catch {
    Alert.alert("Não foi possível revogar", "Entre em contato com o suporte para exercer seus direitos de privacidade.")
  }
}

function LoginScreen() {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [loading, setLoading] = useState(false)

  async function login() {
    if (!email.trim() || !password) return Alert.alert("Atenção", "Informe e-mail e senha.")
    setLoading(true)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
    setLoading(false)
    if (error) Alert.alert("Não foi possível entrar", error.message)
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.loginWrap} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={styles.brandMark}><Scale color="#fff" size={34} /></View>
        <Text style={styles.hero}>NexJud Companion</Text>
        <Text style={styles.subtitle}>Seu escritório no bolso, conectado ao NexJud Workspace.</Text>
        <TextInput style={styles.input} placeholder="E-mail" placeholderTextColor={colors.muted} autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} />
        <TextInput style={styles.input} placeholder="Senha" placeholderTextColor={colors.muted} secureTextEntry value={password} onChangeText={setPassword} onSubmitEditing={login} />
        <Button label={loading ? "Entrando..." : "Entrar"} onPress={login} disabled={loading} />
        {Platform.OS === "ios"
          ? <><Text style={styles.helper}>Acesso exclusivo a contas NexJud já existentes. Não há cadastro, contratação nem compras neste aplicativo.</Text>
              <Pressable onPress={() => Linking.openURL("mailto:suporte@nexjud.com.br?subject=Acesso%20NexJud")}><Text style={styles.linkText}>Precisa de ajuda para entrar? Contate o suporte.</Text></Pressable></>
          : <Pressable onPress={() => Linking.openURL(`${WEB_URL}/login`)}><Text style={styles.linkText}>Criar conta ou recuperar senha</Text></Pressable>}
        <View style={styles.inline}><ShieldCheck color={colors.success} size={17} /><Text style={styles.helper}>Mesma conta, casos, documentos e análises da NexJud.</Text></View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const brDate = (iso?: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "")

function daysUntil(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number)
  const t = new Date()
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(t.getFullYear(), t.getMonth(), t.getDate())) / 86_400_000)
}

function calendarUrl(title: string, iso: string, details: string) {
  const day = iso.slice(0, 10).replace(/-/g, "")
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number)
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10).replace(/-/g, "")
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${day}/${next}&details=${encodeURIComponent(details)}`
}

// Mensagem para o cliente: a IA escreve, o advogado revisa no WhatsApp/e-mail pelo menu de compartilhar.
async function shareClientMessage(source: { intimationId?: string; noticeId?: string; caseId?: string | null }) {
  const { data, error } = await supabase.functions.invoke("client-update", { body: source })
  if (error || !data?.message) {
    let text = "Não foi possível escrever a mensagem agora."
    try { const body = await (error as any)?.context?.json?.(); if (typeof body?.error === "string") text = body.error } catch { /* padrão */ }
    return Alert.alert("Mensagem para o cliente", text)
  }
  await Share.share({ message: String(data.message), title: String(data.subject || "Atualização do seu processo") })
}

// Intimações em nome da OAB do advogado (DJEN), com o prazo contado.
function IntimationsCard({ limit, title = "INTIMAÇÕES E PRAZOS" }: { limit?: number; title?: string }) {
  const [items, setItems] = useState<any[]>([])
  const [hasOab, setHasOab] = useState<boolean | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [uf, setUf] = useState("SP")
  const [oabNumber, setOabNumber] = useState("")
  const [adding, setAdding] = useState(false)

  async function addOab() {
    const uid = await getUserId()
    const number = oabNumber.replace(/\D/g, "").replace(/^0+/, "")
    const state = uf.trim().toUpperCase()
    if (!uid || !/^[A-Z]{2}$/.test(state) || !number || number.length > 8) return Alert.alert("OAB", "Informe a UF (ex.: SP) e o número da OAB.")
    setAdding(true)
    const { error } = await supabase.from("lawyer_oabs").insert({ user_id: uid, uf: state, number })
    if (error && error.code !== "23505") { setAdding(false); return Alert.alert("OAB", "Não foi possível cadastrar agora. Tente de novo.") }
    await supabase.functions.invoke("oab-intimations", { body: {} })
    setAdding(false)
    setOabNumber("")
    await load()
  }

  async function load() {
    const uid = await getUserId()
    if (!uid) return
    const [o, i] = await Promise.all([
      supabase.from("lawyer_oabs").select("id", { count: "exact", head: true }).eq("user_id", uid),
      supabase.from("oab_intimations").select("id,process_number,case_id,court,document_type,due_date,link,deadline").eq("user_id", uid).eq("status", "open").order("due_date", { ascending: true, nullsFirst: false }).limit(limit || 50),
    ])
    setHasOab((o.count || 0) > 0)
    setItems(i.data || [])
  }
  useEffect(() => { load() }, [])

  async function done(id: string) {
    await supabase.from("oab_intimations").update({ status: "done", done_at: new Date().toISOString() }).eq("id", id)
    setItems(list => list.filter(i => i.id !== id))
  }

  if (hasOab === null) return null
  return <View style={styles.card}>
    <Text style={styles.eyebrow}>{title}</Text>
    {!hasOab ? <View style={{ gap: 8 }}>
      <Text style={styles.helper}>Informe sua OAB e trazemos todo dia as intimações publicadas no Diário de Justiça Eletrônico Nacional em seu nome, com o prazo já contado.</Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <TextInput style={[styles.input, { width: 70 }]} value={uf} onChangeText={t => setUf(t.toUpperCase().slice(0, 2))} autoCapitalize="characters" placeholder="UF" placeholderTextColor={colors.muted} />
        <TextInput style={[styles.input, { flex: 1 }]} value={oabNumber} onChangeText={setOabNumber} keyboardType="number-pad" placeholder="Número da OAB" placeholderTextColor={colors.muted} />
      </View>
      <Button label={adding ? "Buscando intimações..." : "Acompanhar minha OAB"} onPress={addOab} disabled={adding} />
    </View>
      : !items.length ? <Text style={styles.helper}>Nenhuma intimação em aberto. Avisamos por e-mail assim que sair a próxima.</Text>
      : items.map(i => {
        const n = i.due_date ? daysUntil(i.due_date) : null
        const urgent = n !== null && n <= 3
        return <View key={i.id} style={[styles.rowCard, { flexDirection: "column", alignItems: "stretch" }, urgent && { borderColor: colors.warning }]}>
          <Text style={styles.cardTitle}>{i.document_type || "Intimação"} · {i.process_number}</Text>
          <Text style={[styles.body, urgent && { color: colors.warning }]}>{i.due_date ? `Prazo até ${brDate(i.due_date)}${n !== null ? (n < 0 ? " (vencido)" : n === 0 ? " (hoje)" : ` (em ${n} dias)`) : ""}` : "Sem prazo no texto: confira no tribunal"}{i.deadline?.label ? ` · ${i.deadline.label}` : ""}</Text>
          <View style={styles.chipRow}>
            {i.due_date ? <Pressable onPress={() => Linking.openURL(calendarUrl(`Prazo: ${i.deadline?.label || "intimação"} · ${i.process_number || ""}`, i.due_date, "Prazo contado pelo NexJud. Confirme no sistema do tribunal."))}><Text style={styles.linkTextSmall}>Agenda</Text></Pressable> : null}
            {i.link ? <Pressable onPress={() => Linking.openURL(i.link)}><Text style={styles.linkTextSmall}>Ver no tribunal</Text></Pressable> : null}
            <Pressable disabled={busy === i.id} onPress={async () => { setBusy(i.id); await shareClientMessage({ intimationId: i.id, caseId: i.case_id }); setBusy(null) }}><Text style={styles.linkTextSmall}>{busy === i.id ? "Escrevendo…" : "Avisar cliente"}</Text></Pressable>
            <Pressable onPress={() => done(i.id)}><Text style={[styles.linkTextSmall, { color: colors.success }]}>Cumprida</Text></Pressable>
          </View>
        </View>
      })}
  </View>
}

const RISK_LABEL: Record<string, string> = { baixo: "risco baixo", moderado: "risco moderado", alto: "risco alto", critico: "risco crítico" }
const maskCnpj = (v: string) => v.replace(/\D/g, "").slice(0, 14).replace(/^(\d{2})(\d)/, "$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d)/, ".$1/$2").replace(/(\d{4})(\d)/, "$1-$2")

async function invokeWithMessage(name: string, body: Record<string, unknown>): Promise<{ data: any; error: string | null }> {
  const { data, error } = await supabase.functions.invoke(name, { body })
  if (!error) return { data, error: null }
  let message = "Não foi possível concluir agora. Tente de novo em instantes."
  try { const payload = await (error as any)?.context?.json?.(); if (typeof payload?.error === "string") message = payload.error } catch { /* padrão */ }
  return { data: null, error: message }
}

// "A empresa paga?": dossiê do CNPJ e monitoramento de devedores (Edge Functions cnpj-dossier e debtor-monitor).
function DebtorsCard() {
  const [cnpj, setCnpj] = useState("")
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<any>(null)
  const [alerts, setAlerts] = useState<any[]>([])
  const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })

  useEffect(() => {
    (async () => {
      const uid = await getUserId()
      if (!uid) return
      const { data } = await supabase.from("automation_notifications").select("id,title,message,priority").eq("user_id", uid).eq("type", "debtor_alert").is("read_at", null).order("created_at", { ascending: false }).limit(3)
      setAlerts(data || [])
    })()
  }, [])

  async function search() {
    setLoading(true)
    const { data, error } = await invokeWithMessage("cnpj-dossier", { cnpj })
    setLoading(false)
    if (error) return Alert.alert("Dossiê do CNPJ", error)
    setResult(data)
  }
  async function monitor() {
    const { error } = await invokeWithMessage("debtor-monitor", { action: "add", cnpj: result?.dossier?.cnpj })
    if (error) return Alert.alert("Monitorar devedor", error)
    setResult({ ...result, monitored: true })
  }

  const d = result?.dossier
  return <View style={styles.card}>
    <Text style={styles.eyebrow}>A EMPRESA PAGA?</Text>
    <Text style={styles.helper}>Antes de processar, veja processos, execuções fiscais e recuperação judicial do CNPJ.</Text>
    {alerts.map(a => <View key={a.id} style={[styles.rowCard, { flexDirection: "column", alignItems: "stretch" }, (a.priority === "critical" || a.priority === "high") && { borderColor: colors.warning }]}>
      <Text style={styles.cardTitle}>{a.title}</Text>
      <Text style={styles.body}>{a.message}</Text>
    </View>)}
    <View style={{ flexDirection: "row", gap: 8 }}>
      <TextInput style={[styles.input, { flex: 1 }]} value={cnpj} onChangeText={t => setCnpj(maskCnpj(t))} keyboardType="number-pad" placeholder="CNPJ da empresa" placeholderTextColor={colors.muted} />
    </View>
    <Button label={loading ? "Consultando tribunais..." : "Ver dossiê"} onPress={search} disabled={loading} />
    {d ? <View style={[styles.rowCard, { flexDirection: "column", alignItems: "stretch" }]}>
      <Text style={styles.cardTitle}>{d.company?.name || maskCnpj(d.cnpj)} · {RISK_LABEL[d.risk?.level] || ""}</Text>
      <Text style={styles.body}>{d.asDefendant.count} processos como ré ({d.asDefendant.active} ativos{d.asDefendant.value ? `, ${brl(d.asDefendant.value)}` : ""}) · {d.fiscal.active} execuções fiscais ativas · {d.collections.active} cobranças ativas · {d.labor.active} trabalhistas ativas{d.insolvency?.length ? " · recuperação judicial/falência" : ""}</Text>
      {(d.risk?.reasons || []).slice(0, 3).map((r: string) => <Text key={r} style={styles.helper}>• {r}</Text>)}
      <View style={styles.chipRow}>
        <Pressable onPress={() => Linking.openURL(`${WEB_URL}/dashboard/devedores`)}><Text style={styles.linkTextSmall}>Dossiê completo</Text></Pressable>
        <Pressable disabled={result?.monitored} onPress={monitor}><Text style={[styles.linkTextSmall, result?.monitored && { color: colors.success }]}>{result?.monitored ? "Monitorado" : "Monitorar devedor"}</Text></Pressable>
      </View>
      <Text style={styles.helper}>Sinal indicativo, com dados dos tribunais e da Receita. Confirme nos autos.</Text>
    </View> : null}
  </View>
}

function HomeScreen({ navigation }: any) {
  const [profile, setProfile] = useState<any>(null)
  const [cases, setCases] = useState<any[]>([])
  const [counts, setCounts] = useState({ docs: 0, chats: 0, cnj: 0 })
  const [agenda, setAgenda] = useState<AgendaItem[]>([])
  const [refreshing, setRefreshing] = useState(false)
  const [processNumber, setProcessNumber] = useState("")
  const [notices, setNotices] = useState<any[]>([])

  async function load() {
    setRefreshing(true)
    const uid = await getUserId()
    if (!uid) return setRefreshing(false)
    const updates = await supabase.from("automation_notifications").select("id,case_id,title,message,priority,metadata,read_at,created_at").eq("user_id", uid).eq("type", "process_movement").is("read_at", null).order("created_at", { ascending: false }).limit(5)
    setNotices(updates.data || [])
    const [p, c, d, h, n] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", uid).maybeSingle(),
      supabase.from("legal_cases").select("*").eq("user_id", uid).order("updated_at", { ascending: false }).limit(5),
      supabase.from("knowledge_documents").select("id", { count: "exact", head: true }).eq("user_id", uid),
      supabase.from("chat_sessions").select("id", { count: "exact", head: true }).eq("user_id", uid),
      supabase.from("cnj_processes").select("id", { count: "exact", head: true }).eq("user_id", uid),
    ])
    setProfile(p.data); setCases(c.data || [])
    setCounts({ docs: d.count || 0, chats: h.count || 0, cnj: n.count || 0 })
    const raw = await AsyncStorage.getItem(`nexjud-agenda-${uid}`)
    setAgenda(raw ? JSON.parse(raw) : [])
    setRefreshing(false)
  }

  useEffect(() => { load() }, [])

  const firstName = (profile?.name || profile?.full_name || "Advogado").split(" ")[0]
  const today = new Date().toISOString().slice(0, 10)
  const todayItems = agenda.filter(i => i.date === today && !i.done)

  function analyzeCourt() {
    const value = processNumber.trim()
    if (!value) return Alert.alert("Informe o processo", "Digite ou cole o número CNJ para iniciar a análise.")
    navigation.getParent()?.navigate("CourtAnalysis", { cnj: value })
  }

  const actions = [
    { title: "Analisar documento", subtitle: "Foto, PDF ou DOCX", icon: FileSearch, parent: "Scanner" },
    { title: "Fortalecer uma peça", subtitle: "Rascunho e argumentos", icon: FilePlus2, parent: "Studio" },
    { title: "Treinar argumentos", subtitle: "Prepare audiência e sustentação", icon: Gavel, parent: "HearingPicker" },
    { title: "Perguntar à IA", subtitle: "Legal Brain contextual", icon: Brain, route: "IA" },
    { title: "Tire sua dúvida", subtitle: "Seu Direito by NexJud — gratuito", icon: Scale, parent: "SeuDireito" },
    { title: "Consultar casos", subtitle: "Dossiês e estratégia", icon: Briefcase, route: "Casos" },
    { title: "Preparar minuta", subtitle: "Peças e documentos com IA", icon: WandSparkles, parent: "Studio" },
    ...(Platform.OS === "ios" ? [] : [{ title: "Ferramentas avançadas", subtitle: "Inteligência e estratégia completas", icon: Sparkles, parent: "AdvancedTools" }]),
  ]

  return (
    <ScrollView style={styles.safe} contentContainerStyle={styles.page} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} tintColor={colors.primary} />}>
      <View style={styles.topRow}>
        <View style={{ flex: 1 }}><Text style={styles.eyebrow}>NEXJUD · CONHECE SEU PROCESSO E SEU JUIZ</Text><Text style={styles.hero}>Olá, {firstName}.</Text></View>
        <Pressable style={styles.iconButton} onPress={() => navigation.navigate("Agenda")}><Bell color={colors.text} size={21} /></Pressable>
      </View>

      <IntimationsCard limit={3} />
      <DebtorsCard />

      <View style={styles.card}>
        <Text style={styles.eyebrow}>MEUS PROCESSOS</Text>
        {notices.length ? notices.map((n: any) => <Pressable key={n.id} style={styles.rowCard} onPress={() => n.metadata?.process_number && navigation.getParent()?.navigate("CourtAnalysis", { cnj: String(n.metadata.process_number) })}>
          <Bell color={n.priority === "critical" || n.priority === "high" ? colors.warning : colors.primary} size={18} />
          <View style={{ flex: 1 }}><Text style={styles.cardTitle}>{n.title}</Text><Text style={styles.body}>{String(n.message || "").split("\n").slice(0, 2).join("\n")}</Text>
            <Pressable onPress={() => shareClientMessage({ noticeId: n.id, caseId: n.case_id })}><Text style={styles.linkTextSmall}>Avisar cliente</Text></Pressable></View>
        </Pressable>) : <Text style={styles.helper}>Nenhuma novidade nova. Acompanhamos o DJEN todos os dias e avisamos por e-mail o que mudar.</Text>}
      </View>

      <View style={styles.statusCard}>
        <View style={styles.inline}><Scale color={colors.primary} size={21} /><Text style={styles.cardTitle}>Estratégia do caso</Text></View>
        <Text style={styles.body}>Digite o CNJ: mostramos como o juízo tem decidido e sugerimos três teses, com as decisões que as sustentam.</Text>
        <TextInput style={styles.input} placeholder="Digite ou cole o número CNJ" placeholderTextColor={colors.muted} value={processNumber} onChangeText={setProcessNumber} autoCapitalize="none" />
        <Button label="ANALISAR PROCESSO" onPress={analyzeCourt} icon={<Search color="#fff" size={18} />} />
        <Text style={styles.helper}>Fontes oficiais (DJEN/CNJ e tribunais), com link de cada decisão. A NexJud não prevê êxito.</Text>
      </View>

      <Text style={styles.sectionTitle}>O que você quer fazer agora?</Text>
      <View style={styles.actionGrid}>
        {actions.map(({ title, subtitle, icon: Icon, route, parent }) => (
          <Pressable key={title} style={styles.actionCard} onPress={() => parent ? navigation.getParent()?.navigate(parent) : navigation.navigate(route)}>
            <View style={styles.actionIcon}><Icon color={colors.primary} size={24} /></View>
            <Text style={styles.cardTitle}>{title}</Text><Text style={styles.helper}>{subtitle}</Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.sectionHeader}><Text style={styles.sectionTitle}>Sua atividade</Text><Pressable onPress={() => navigation.navigate("Agenda")}><Text style={styles.linkTextSmall}>Ver agenda</Text></Pressable></View>
      <View style={styles.metricsRow}>
        <Metric value={counts.cnj} label="Processos" icon={<Scale color={colors.primary} size={18} />} />
        <Metric value={counts.docs} label="Documentos" icon={<FileText color={colors.primary} size={18} />} />
        <Metric value={todayItems.length} label="Hoje" icon={<CalendarDays color={colors.primary} size={18} />} />
      </View>

      <View style={styles.sectionHeader}><Text style={styles.sectionTitle}>Casos recentes</Text><Pressable onPress={() => navigation.navigate("Casos")}><Text style={styles.linkTextSmall}>Ver todos</Text></Pressable></View>
      {cases.length ? cases.map(item => <CaseCard key={item.id} item={item} onPress={() => navigation.getParent()?.navigate("CaseDetail", { caseId: item.id })} />) :
        <Empty title="Comece pela análise de um processo" text="Informe o número CNJ acima. Seus casos e documentos continuarão disponíveis aqui." />}
    </ScrollView>
  )
}

function Metric({ value, label, icon }: any) {
  return <View style={styles.metric}>{icon}<Text style={styles.metricValue}>{value}</Text><Text style={styles.helper}>{label}</Text></View>
}

function Empty({ title, text }: any) {
  return <View style={styles.empty}><CircleAlert color={colors.muted} size={26} /><Text style={styles.cardTitle}>{title}</Text><Text style={[styles.helper, { textAlign: "center" }]}>{text}</Text></View>
}

function CaseCard({ item, onPress }: any) {
  const label = item.title || item.client_name || item.process_number || "Caso jurídico"
  const phase = item.phase || item.status || "Em acompanhamento"
  const attention = item.risk_level || item.priority || "Normal"
  return (
    <Pressable style={styles.caseCard} onPress={onPress}>
      <View style={{ flex: 1, gap: 6 }}>
        <Text style={styles.cardTitle} numberOfLines={1}>{label}</Text>
        <Text style={styles.helper} numberOfLines={1}>{item.process_number || item.court || "Processo não informado"}</Text>
        <View style={styles.chipRow}><Text style={styles.chip}>{phase}</Text><Text style={styles.chip}>Atenção: {attention}</Text></View>
      </View>
      <ChevronRight color={colors.muted} size={22} />
    </Pressable>
  )
}

function ChatScreen() {
  const [message, setMessage] = useState("")
  const [messages, setMessages] = useState<any[]>([])
  const [cases, setCases] = useState<any[]>([])
  const [caseId, setCaseId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [sessions, setSessions] = useState<any[]>([])
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [historyError, setHistoryError] = useState("")
  async function loadSessions() {
    const uid = await getUserId()
    if (!uid) return
    const { data, error } = await supabase.from("chat_sessions").select("*").eq("user_id", uid).order("updated_at", { ascending: false }).limit(30)
    if (error) setHistoryError("Não foi possível carregar as conversas.")
    else { setSessions(data || []); setHistoryError("") }
  }
  async function openSession(id: string) {
    const uid = await getUserId()
    if (!uid) return
    const { data, error } = await supabase.from("chat_messages").select("*").eq("session_id", id).eq("user_id", uid).order("created_at", { ascending: true })
    if (error) setHistoryError("Falha ao abrir a conversa.")
    else { setSessionId(id); setMessages(data || []); setHistoryError("") }
  }
  useEffect(() => { loadSessions() }, [])


  useEffect(() => {
    getUserId().then(async uid => {
      if (!uid) return
      const { data } = await supabase.from("legal_cases").select("id,title,client_name,process_number").eq("user_id", uid).order("updated_at", { ascending: false }).limit(20)
      setCases(data || [])
    })
  }, [])

  async function send(text = message) {
    const prompt = text.trim()
    if (!prompt || loading) return
    if (!(await confirmIosAiConsent())) return
    setMessages(prev => [...prev, { role: "user", content: prompt }])
    setMessage("")
    setLoading(true)
    try {
      const uid = await getUserId()
      if (!uid) throw new Error("Entre novamente na sua conta.")
      let id = sessionId
      if (!id) {
        const created = await supabase.from("chat_sessions").insert({ user_id: uid, title: prompt.slice(0, 60) }).select().single()
        if (created.error) throw created.error
        id = created.data.id
        setSessionId(id)
      }
      const saved = await supabase.from("chat_messages").insert({ user_id: uid, session_id: id, role: "user", content: prompt })
      if (saved.error) throw saved.error
      const { data, error } = await supabase.functions.invoke("legal-chat-ai", { body: { userId: uid, sessionId: id, message: prompt, caseId } })
      if (error || data?.error) throw error || new Error(data.error)
      const answer = data?.answer || data?.response || data?.message
      if (!answer) throw new Error("A IA não retornou uma resposta válida.")
      const savedAnswer = await supabase.from("chat_messages").insert({ user_id: uid, session_id: id, role: "assistant", content: answer, context_used: data?.contextUsed || data?.context || {} }).select().single()
      if (savedAnswer.error) throw savedAnswer.error
      setMessages(prev => [...prev, savedAnswer.data])
      await supabase.from("chat_sessions").update({ updated_at: new Date().toISOString(), summary: String(answer).slice(0, 240) }).eq("id", id).eq("user_id", uid)
      await loadSessions()
    } catch (e: any) {
      Alert.alert("Falha no Legal Brain", e.message || "Tente novamente.")
    } finally { setLoading(false) }
  }

  return (
    <KeyboardAvoidingView style={styles.safe} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={styles.pageFlex}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalChips}>
          <Pressable style={styles.selectorChip} onPress={() => { setSessionId(null); setMessages([]) }}><Text style={styles.selectorText}>+ Nova conversa</Text></Pressable>
          {sessions.map(item => <Pressable key={item.id} style={[styles.selectorChip, sessionId === item.id && styles.selectorChipActive]} onPress={() => openSession(item.id)}><Text style={styles.selectorText} numberOfLines={1}>{item.title || "Conversa"}</Text></Pressable>)}
        </ScrollView>
        {historyError ? <Text style={{color:colors.danger}}>{historyError}</Text> : null}
        <ScreenTitle eyebrow="LEGAL BRAIN" title="Pergunte. Analise. Decida." subtitle="Use o contexto do caso, seus documentos e as fontes jurídicas do NexJud." />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalChips}>
          <Pressable style={[styles.selectorChip, !caseId && styles.selectorChipActive]} onPress={() => setCaseId(null)}><Text style={styles.selectorText}>Sem caso</Text></Pressable>
          {cases.map(c => <Pressable key={c.id} style={[styles.selectorChip, caseId === c.id && styles.selectorChipActive]} onPress={() => setCaseId(c.id)}><Text style={styles.selectorText} numberOfLines={1}>{c.title || c.client_name || c.process_number || "Caso"}</Text></Pressable>)}
        </ScrollView>

        {!messages.length ? (
          <ScrollView contentContainerStyle={{ gap: 9 }}>
            <Text style={styles.sectionTitle}>Sugestões inteligentes</Text>
            {quickPrompts.map(p => <Pressable key={p} style={styles.promptCard} onPress={() => send(p)}><Sparkles color={colors.primary} size={18} /><Text style={[styles.body, { flex: 1 }]}>{p}</Text><ArrowRight color={colors.muted} size={18} /></Pressable>)}
          </ScrollView>
        ) : (
          <FlatList data={messages} keyExtractor={(_, i) => String(i)} contentContainerStyle={{ gap: 10, paddingVertical: 8 }} renderItem={({ item }) => (
            <View style={[styles.message, item.role === "user" ? styles.userMessage : styles.aiMessage]}>
              <Text style={styles.body}>{item.content}</Text>
              {item.context ? <Text style={styles.contextText}>Fontes e contexto considerados pelo Legal Brain.</Text> : null}
            </View>
          )} />
        )}

        {loading ? <View style={styles.inline}><ActivityIndicator color={colors.primary} /><Text style={styles.helper}>Consultando documentos, casos e fontes...</Text></View> : null}
        <View style={styles.composer}>
          <TextInput style={styles.composerInput} placeholder="Pergunte ao Legal Brain..." placeholderTextColor={colors.muted} multiline value={message} onChangeText={setMessage} />
          <Pressable style={styles.sendButton} onPress={() => send()}><Send color="#fff" size={20} /></Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  )
}

function CasesScreen({ navigation }: any) {
  const [cases, setCases] = useState<any[]>([])
  const [query, setQuery] = useState("")
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    getUserId().then(async uid => {
      if (!uid) return
      const { data } = await supabase.from("legal_cases").select("*").eq("user_id", uid).order("updated_at", { ascending: false })
      setCases(data || [])
      setLoading(false)
    })
  }, [])

  const filtered = cases.filter(c => JSON.stringify(c).toLowerCase().includes(query.toLowerCase()))
  if (loading) return <Loader label="Carregando casos..." />
  return (
    <View style={styles.safe}>
      <View style={styles.pageFlex}>
        <ScreenTitle eyebrow="CARTEIRA JURÍDICA" title="Casos" subtitle="Processos, estratégia, documentos e próximas ações em um só lugar." />
        <View style={styles.searchBox}><Search color={colors.muted} size={19} /><TextInput style={styles.searchInput} placeholder="Cliente, processo, tribunal ou assunto" placeholderTextColor={colors.muted} value={query} onChangeText={setQuery} /></View>
        <FlatList data={filtered} keyExtractor={i => i.id} contentContainerStyle={{ gap: 10, paddingBottom: 30 }} renderItem={({ item }) => <CaseCard item={item} onPress={() => navigation.getParent()?.navigate("CaseDetail", { caseId: item.id })} />} ListEmptyComponent={<Empty title="Nenhum caso encontrado" text="Revise sua busca ou cadastre um caso no Workspace." />} />
      </View>
    </View>
  )
}

function CaseDetailScreen({ route, navigation }: any) {
  const [item, setItem] = useState<any>(null)
  const [docs, setDocs] = useState<any[]>([])
  const [cnj, setCnj] = useState<any[]>([])
  const caseId = route.params?.caseId

  useEffect(() => {
    Promise.all([
      supabase.from("legal_cases").select("*").eq("id", caseId).maybeSingle(),
      supabase.from("knowledge_documents").select("*").eq("case_id", caseId).order("created_at", { ascending: false }).limit(10),
      supabase.from("cnj_processes").select("*").eq("case_id", caseId).limit(5),
    ]).then(([c, d, n]) => { setItem(c.data); setDocs(d.data || []); setCnj(n.data || []) })
  }, [caseId])

  if (!item) return <Loader label="Abrindo dossiê do caso..." />
  return (
    <ScrollView style={styles.safe} contentContainerStyle={styles.page}>
      <Pressable onPress={() => navigation.goBack()}><Text style={styles.linkTextSmall}>← Voltar</Text></Pressable>
      <ScreenTitle eyebrow="DOSSIÊ VIVO" title={item.title || item.client_name || "Caso jurídico"} subtitle={item.process_number || item.court || "Processo em acompanhamento"} />
      <View style={styles.statusCard}><Text style={styles.cardTitle}>Resumo executivo</Text><Text style={styles.body}>{item.summary || item.description || "O resumo será enriquecido conforme documentos, conversas e movimentações forem vinculados."}</Text></View>
      <View style={styles.actionRow}>
        <Button label="Modo audiência" onPress={() => navigation.navigate("Hearing", { caseId })} icon={<Gavel color="#fff" size={18} />} />
        <Button label="Perguntar à IA" secondary onPress={() => navigation.navigate("Main", { screen: "IA" })} icon={<Brain color={colors.primary} size={18} />} />
      </View>
      <InfoBlock title="Estratégia" text={item.strategy || item.legal_strategy || "Ainda não registrada."} />
      <InfoBlock title="Riscos e fragilidades" text={item.risks || item.risk_analysis || "Aguardando análise."} />
      <Text style={styles.sectionTitle}>Documentos ({docs.length})</Text>
      {docs.length ? docs.map(d => <View key={d.id} style={styles.rowCard}><FileText color={colors.primary} size={20} /><View style={{ flex: 1 }}><Text style={styles.body}>{d.title || d.file_name || "Documento"}</Text><Text style={styles.helper}>{d.status === "uploaded" ? "Aguardando processamento" : "Disponível"}</Text></View></View>) : <Empty title="Sem documentos vinculados" text="Use o Scanner para adicionar documentos a este caso." />}
      <Text style={styles.sectionTitle}>Movimentações CNJ ({cnj.length})</Text>
      {cnj.length ? cnj.map(n => <View key={n.id} style={styles.rowCard}><Scale color={colors.primary} size={20} /><Text style={[styles.body, { flex: 1 }]}>{n.last_movement || n.status || n.process_number || "Processo monitorado"}</Text></View>) : <Empty title="Sem movimentações disponíveis" text="Vincule ou consulte o processo CNJ no Workspace." />}
    </ScrollView>
  )
}

function InfoBlock({ title, text }: any) {
  return <View style={styles.card}><Text style={styles.cardTitle}>{title}</Text><Text style={styles.body}>{text}</Text></View>
}

function AgendaScreen() {
  const [items, setItems] = useState<AgendaItem[]>([])
  const [title, setTitle] = useState("")
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [type, setType] = useState<AgendaItem["type"]>("tarefa")
  const [uid, setUid] = useState<string | null>(null)

  useEffect(() => { getUserId().then(async id => { setUid(id); if (id) { const raw = await AsyncStorage.getItem(`nexjud-agenda-${id}`); setItems(raw ? JSON.parse(raw) : []) } }) }, [])

  async function save(next: AgendaItem[]) {
    setItems(next)
    if (uid) await AsyncStorage.setItem(`nexjud-agenda-${uid}`, JSON.stringify(next))
  }

  function add() {
    if (!title.trim()) return
    save([{ id: String(Date.now()), title: title.trim(), date, type }, ...items])
    setTitle("")
  }

  return (
    <ScrollView style={styles.safe} contentContainerStyle={styles.page}>
      <ScreenTitle eyebrow="AGENDA JURÍDICA" title="Prazos, audiências e tarefas" subtitle="Intimações da sua OAB com o prazo contado, e seus compromissos." />
      <IntimationsCard title="PRAZOS DAS INTIMAÇÕES" />
      <View style={styles.card}>
        <TextInput style={styles.input} placeholder="Novo compromisso" placeholderTextColor={colors.muted} value={title} onChangeText={setTitle} />
        <TextInput style={styles.input} placeholder="AAAA-MM-DD" placeholderTextColor={colors.muted} value={date} onChangeText={setDate} />
        <View style={styles.chipRow}>{(["tarefa", "prazo", "audiencia"] as const).map(t => <Pressable key={t} style={[styles.selectorChip, type === t && styles.selectorChipActive]} onPress={() => setType(t)}><Text style={styles.selectorText}>{t}</Text></Pressable>)}</View>
        <Button label="Adicionar" onPress={add} icon={<Plus color="#fff" size={18} />} />
      </View>
      {items.length ? items.sort((a, b) => a.date.localeCompare(b.date)).map(i => (
        <Pressable key={i.id} style={[styles.rowCard, i.done && { opacity: .5 }]} onPress={() => save(items.map(x => x.id === i.id ? { ...x, done: !x.done } : x))}>
          {i.type === "prazo" ? <Clock3 color={colors.warning} size={20} /> : i.type === "audiencia" ? <Gavel color={colors.primary} size={20} /> : <ListTodo color={colors.success} size={20} />}
          <View style={{ flex: 1 }}><Text style={styles.body}>{i.title}</Text><Text style={styles.helper}>{i.date} · {i.type}</Text></View>
          <CheckCircle2 color={i.done ? colors.success : colors.muted} size={21} />
        </Pressable>
      )) : <Empty title="Agenda vazia" text="Adicione prazos, audiências e tarefas. A automação CNJ será conectada depois pelo n8n." />}
    </ScrollView>
  )
}

function ScannerScreen() {
  const [uploading, setUploading] = useState(false)
  const [cases, setCases] = useState<any[]>([])
  const [caseId, setCaseId] = useState<string | null>(null)

  useEffect(() => { getUserId().then(async uid => { if (!uid) return; const { data } = await supabase.from("legal_cases").select("id,title,client_name,process_number").eq("user_id", uid).limit(20); setCases(data || []) }) }, [])

  async function upload(asset: any) {
    const uid = await getUserId()
    if (!uid) return
    setUploading(true)
    try {
      const response = await fetch(asset.uri)
      const blob = await response.blob()
      const name = asset.name || `documento-${Date.now()}.jpg`
      const safe = name.replace(/[^a-zA-Z0-9._-]/g, "-")
      const path = `${uid}/mobile/${Date.now()}-${safe}`
      const { error } = await supabase.storage.from("knowledge-files").upload(path, blob, { contentType: asset.mimeType || "application/octet-stream" })
      if (error) throw error
      const payload: any = { user_id: uid, title: name, document_type: "mobile_upload", file_name: name, file_url: path, content: "Documento enviado pelo Companion. Aguardando processamento.", status: "uploaded" }
      if (caseId) payload.case_id = caseId
      const inserted = await supabase.from("knowledge_documents").insert(payload)
      if (inserted.error) throw inserted.error
      Alert.alert("Documento recebido", "Ele já está sincronizado com o Workspace e pronto para o processamento jurídico.")
    } catch (e: any) { Alert.alert("Erro no envio", e.message || "Tente novamente.") } finally { setUploading(false) }
  }

  async function camera() {
    if (uploading) return
    try {
      const p = await ImagePicker.requestCameraPermissionsAsync()
      if (!p.granted) {
        Alert.alert("Permissão necessária", "Autorize o acesso à câmera nos Ajustes do iPad ou iPhone para fotografar documentos.")
        return
      }
      const r = await ImagePicker.launchCameraAsync({ quality: .9, mediaTypes: ["images"] })
      if (!r.canceled && r.assets?.[0]) await upload({ ...r.assets[0], name: `foto-${Date.now()}.jpg` })
    } catch (error: any) {
      Alert.alert("Câmera indisponível", error?.message || "Não foi possível abrir a câmera. Tente importar um arquivo.")
    }
  }

  async function file() {
    if (uploading) return
    try {
      const r = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        type: ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "image/*"],
      })
      if (!r.canceled && r.assets?.[0]) await upload(r.assets[0])
    } catch (error: any) {
      Alert.alert("Não foi possível abrir Arquivos", error?.message || "Tente novamente ou escolha outro documento.")
    }
  }

  return (
    <ScrollView style={styles.safe} contentContainerStyle={styles.page}>
      <ScreenTitle eyebrow="LEGAL LENS" title="Scanner inteligente" subtitle="Capture um documento e leve-o diretamente ao caso, ao Dossiê Vivo e ao Legal Brain." />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalChips}>
        <Pressable style={[styles.selectorChip, !caseId && styles.selectorChipActive]} onPress={() => setCaseId(null)}><Text style={styles.selectorText}>Knowledge Base</Text></Pressable>
        {cases.map(c => <Pressable key={c.id} style={[styles.selectorChip, caseId === c.id && styles.selectorChipActive]} onPress={() => setCaseId(c.id)}><Text style={styles.selectorText}>{c.title || c.client_name || c.process_number || "Caso"}</Text></Pressable>)}
      </ScrollView>
      <View style={styles.featureCard}><Camera color={colors.primary} size={38} /><Text style={styles.cardTitle}>Fotografar documento</Text><Text style={styles.body}>Despacho, sentença, contrato, ata, intimação ou prova física.</Text><Button label="Abrir câmera" onPress={camera} disabled={uploading} /></View>
      <View style={styles.featureCard}><Upload color={colors.primary} size={38} /><Text style={styles.cardTitle}>Importar arquivo</Text><Text style={styles.body}>PDF, DOCX ou imagem armazenada no aparelho.</Text><Button label="Selecionar arquivo" secondary onPress={file} disabled={uploading} /></View>
      {uploading ? <View style={styles.inline}><ActivityIndicator color={colors.primary} /><Text style={styles.helper}>Enviando com segurança...</Text></View> : null}
      <View style={styles.statusCard}><WandSparkles color={colors.primary} size={22} /><Text style={[styles.body, { flex: 1 }]}>Após o envio, use o Legal Brain para resumir, revisar riscos, gerar tese ou iniciar uma peça.</Text></View>
    </ScrollView>
  )
}

function StudioScreen({ navigation }: any) {
  const [piece, setPiece] = useState(pieceTypes[0])
  const [facts, setFacts] = useState("")
  const [objective, setObjective] = useState("")
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<any>(null)
  const [drafts, setDrafts] = useState<any[]>([])
  const [notice, setNotice] = useState("")
  async function loadDrafts() {
    const uid = await getUserId()
    if (!uid) return
    const { data } = await supabase.from("drafts").select("*").eq("user_id", uid).order("created_at", { ascending: false }).limit(20)
    setDrafts(data || [])
  }
  useEffect(() => { loadDrafts() }, [])
  async function start() {
    if (!facts.trim() || busy) return
    if (!(await confirmIosAiConsent())) return
    setBusy(true); setNotice("")
    try {
      const uid = await getUserId()
      if (!uid) throw new Error("Entre novamente na sua conta.")
      const draftType = ({ "Petição inicial": "peticao_inicial", "Contestação": "contestacao", "Réplica": "replica", "Recurso": "recurso" } as Record<string,string>)[piece] || piece.toLowerCase().replace(/\s+/g, "_")
      const { data, error } = await supabase.functions.invoke("draft-generator", { body: { caseText: facts, draftType, focus: objective } })
      if (error || data?.error) throw error || new Error(data.error)
      setResult(data)
      const saved = await supabase.from("drafts").insert({ user_id: uid, title: data?.title || piece, draft_type: draftType, case_text: facts, focus: objective, result: data })
      if (saved.error) setNotice("Minuta gerada, mas não salva. Copie o resultado.")
      else { setNotice("Minuta salva no histórico."); await loadDrafts() }
    } catch (err: any) { Alert.alert("Falha ao gerar minuta", err?.message || "Tente novamente.") }
    finally { setBusy(false) }
  }
  return (
    <ScrollView style={styles.safe} contentContainerStyle={styles.page}>
      <ScreenTitle eyebrow="ESTÚDIO JURÍDICO" title="Comece uma peça no celular" subtitle="Estruture o rascunho aqui e continue a revisão completa no Workspace." />
      <Text style={styles.sectionTitle}>Tipo de documento</Text>
      <View style={styles.wrap}>{pieceTypes.map(p => <Pressable key={p} style={[styles.selectorChip, piece === p && styles.selectorChipActive]} onPress={() => setPiece(p)}><Text style={styles.selectorText}>{p}</Text></Pressable>)}</View>
      <TextInput style={[styles.input, styles.textarea]} placeholder="Resuma os fatos relevantes..." placeholderTextColor={colors.muted} multiline value={facts} onChangeText={setFacts} />
      <TextInput style={[styles.input, styles.textareaSmall]} placeholder="Qual é o objetivo principal?" placeholderTextColor={colors.muted} multiline value={objective} onChangeText={setObjective} />
      <Button label={busy ? "Gerando..." : "Gerar e salvar minuta"} onPress={start} disabled={busy} icon={<Sparkles color="#fff" size={18} />} />
      {notice ? <Text style={styles.helper}>{notice}</Text> : null}
      {result ? <View style={styles.card}><Text style={styles.cardTitle}>{result.title || "Minuta gerada"}</Text><Text selectable style={styles.body}>{JSON.stringify(result, null, 2)}</Text></View> : null}
      <Text style={styles.sectionTitle}>Minutas salvas</Text>
      {drafts.map(item => <Pressable key={item.id} style={styles.rowCard} onPress={() => { setResult(item.result); setNotice("Minuta recuperada do histórico.") }}><FileText color={colors.primary} size={20} /><Text style={[styles.body, {flex:1}]}>{item.title || "Minuta"}</Text><ChevronRight color={colors.muted} size={18} /></Pressable>)}
      <Text style={styles.disclaimer}>O conteúdo gerado é um rascunho de apoio e deve ser revisado pelo profissional responsável.</Text>
    </ScrollView>
  )
}

function MeetingNoteScreen({ navigation }: any) {
  const [note, setNote] = useState("")
  function process() {
    if (!note.trim()) return
    navigation.navigate("Main", { screen: "IA", params: { seed: `Transforme esta anotação de reunião em: resumo executivo, decisões, pendências, riscos e lista de tarefas. Anotação: ${note}` } })
  }
  return (
    <ScrollView style={styles.safe} contentContainerStyle={styles.page}>
      <ScreenTitle eyebrow="REUNIÃO" title="Registre antes que se perca" subtitle="Cole ou dite uma anotação e transforme-a em resumo e tarefas." />
      <TextInput style={[styles.input, { minHeight: 220, textAlignVertical: "top" }]} multiline placeholder="Ex.: cliente aceita acordo até R$ 80 mil..." placeholderTextColor={colors.muted} value={note} onChangeText={setNote} />
      <Button label="Gerar resumo e tarefas" onPress={process} icon={<WandSparkles color="#fff" size={18} />} />
    </ScrollView>
  )
}

function HearingPickerScreen({ navigation }: any) {
  const [cases, setCases] = useState<any[]>([])
  useEffect(() => { getUserId().then(async uid => { if (!uid) return; const { data } = await supabase.from("legal_cases").select("*").eq("user_id", uid).order("updated_at", { ascending: false }); setCases(data || []) }) }, [])
  return <ScrollView style={styles.safe} contentContainerStyle={styles.page}><ScreenTitle eyebrow="MODO AUDIÊNCIA" title="Escolha o caso" subtitle="Abra um briefing limpo, objetivo e fácil de consultar." />{cases.map(c => <CaseCard key={c.id} item={c} onPress={() => navigation.navigate("Hearing", { caseId: c.id })} />)}</ScrollView>
}

function HearingScreen({ route, navigation }: any) {
  const [item, setItem] = useState<any>(null)
  useEffect(() => { supabase.from("legal_cases").select("*").eq("id", route.params?.caseId).maybeSingle().then(({ data }) => setItem(data)) }, [])
  if (!item) return <Loader label="Preparando audiência..." />
  const blocks = [
    ["Objetivo", item.objective || item.goal || "Defina o resultado principal da audiência."],
    ["Teses centrais", item.strategy || item.legal_strategy || "Estratégia ainda não registrada."],
    ["Pontos fortes", item.strengths || "Revise documentos e provas favoráveis."],
    ["Fragilidades", item.risks || item.risk_analysis || "Revise riscos antes do ato."],
    ["Perguntas sugeridas", item.hearing_questions || "Quem definiu as obrigações? Quais fatos podem ser comprovados? Há contradições?"],
    ["Pedidos", item.requests || item.claims || "Confirme os pedidos e alternativas de acordo."],
  ]
  return (
    <ScrollView style={styles.hearingSafe} contentContainerStyle={styles.hearingPage}>
      <Pressable onPress={() => navigation.goBack()}><Text style={styles.linkTextSmall}>← Sair do modo audiência</Text></Pressable>
      <Text style={styles.hearingTitle}>{item.title || item.client_name || "Audiência"}</Text>
      <Text style={styles.hearingSubtitle}>{item.process_number || item.court || ""}</Text>
      {blocks.map(([t, v]) => <View key={t} style={styles.hearingBlock}><Text style={styles.eyebrow}>{t}</Text><Text style={styles.hearingText}>{v}</Text></View>)}
    </ScrollView>
  )
}


function AdvancedToolsScreen({ navigation }: any) {
  if (Platform.OS === "ios") return <SafeAreaView style={styles.safe}>
    <Text style={[styles.helper, { padding: 24 }]}>O NexJud Companion iOS oferece apenas as ferramentas de acompanhamento disponíveis no aplicativo, sem links comerciais ou contratação externa.</Text>
    <Button label="Voltar" onPress={() => navigation.goBack()} secondary />
  </SafeAreaView>
  return <ScrollView style={styles.safe} contentContainerStyle={styles.page}>
    <Pressable onPress={() => navigation.goBack()}><Text style={styles.linkTextSmall}>← Voltar</Text></Pressable>
    <ScreenTitle eyebrow="WORKSPACE NEXJUD" title="Ferramentas avançadas" subtitle="Acesse os módulos completos no site da NexJud. Seus casos e documentos continuam na mesma conta." />
    <View style={styles.card}><Text style={styles.helper}>Os módulos abaixo abrem o navegador com o Workspace Web. Talvez seja necessário entrar novamente no navegador. O acesso segue seu plano e permissões.</Text></View>
    {TOOL_GROUPS.map(group => <View key={group.id} style={{ gap: 10 }}>
      <Text style={styles.eyebrow}>{group.label}</Text>
      {group.tools.map(tool => <Pressable key={tool.path} style={styles.rowCard} onPress={() => Linking.openURL(`${WEB_URL}${tool.path}`)}>
        <Sparkles color={colors.primary} size={22} />
        <View style={{ flex: 1, gap: 3 }}><Text style={styles.cardTitle}>{tool.label}</Text><Text style={styles.helper}>{tool.description}</Text></View>
        <ChevronRight color={colors.muted} size={19} />
      </Pressable>)}
    </View>)}
    <Text style={styles.disclaimer}>Consulte as decisões judiciais originais. O DataJud fornece registros processuais, não previsão de resultado.</Text>
  </ScrollView>
}

function ProfileScreen({ navigation }: any) {
  const [profile, setProfile] = useState<any>(null)
  const [email, setEmail] = useState("")
  const [subscription, setSubscription] = useState<{ plan?: string; status?: string; active?: boolean; trial_end?: string | null; current_period_end?: string | null } | null>(null)
  const [subscriptionError, setSubscriptionError] = useState(false)
  async function loadProfileAndPlan() {
    const { data } = await supabase.auth.getUser()
    if (!data.user) return
    setEmail(data.user.email || "")
    const [p, sub] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", data.user.id).maybeSingle(),
      supabase.from("subscriptions").select("plan,status,active,trial_end,current_period_end").eq("user_id", data.user.id).maybeSingle(),
    ])
    setProfile(p.data)
    setSubscription(sub.data)
    setSubscriptionError(Boolean(sub.error))
  }
  useEffect(() => { loadProfileAndPlan() }, [])
  const planLabel: Record<string, string> = {
    trial: "Teste gratuito", pro: "Pro", intelligence: "Intelligence",
    enterprise: "Enterprise", enterprise_plus: "Enterprise Plus",
  }
  const activeTrial = subscription?.status === "trialing" && subscription.active && Boolean(
    subscription.trial_end && Date.parse(subscription.trial_end) > Date.now(),
  )
  const paidPlans = ["pro", "intelligence", "enterprise", "enterprise_plus"]
  const activePaid = subscription?.status === "active" && subscription.active === true
    && paidPlans.includes(subscription.plan || "")
    && (!subscription.current_period_end || Date.parse(subscription.current_period_end) > Date.now())
  const statusLabel = subscriptionError ? "Não foi possível consultar sua assinatura"
    : activePaid ? "Plano ativo"
    : activeTrial ? "Teste gratuito ativo"
    : subscription ? "Acesso não ativo ou vencido"
    : "Assinatura ainda não encontrada"

  const open = (path: string) => Linking.openURL(`${WEB_URL}${path}`)
  return (
    <ScrollView style={styles.safe} contentContainerStyle={styles.page}>
      <View style={styles.profileIcon}><User color="#fff" size={32} /></View>
      <Text style={styles.hero}>{profile?.name || profile?.full_name || "Minha conta"}</Text><Text style={styles.subtitle}>{email}</Text>
      <View style={styles.statusCard}><CheckCircle2 color={colors.success} size={21} /><View style={{ flex: 1 }}><Text style={styles.cardTitle}>NexJud sincronizado</Text><Text style={styles.helper}>Workspace e Companion compartilham conta e dados.</Text></View></View>
      {Platform.OS !== "ios" ? <>
        <Menu label="Abrir Workspace" onPress={() => Linking.openURL(WEB_URL)} />
        <Menu label="Ferramentas avançadas" onPress={() => navigation.getParent()?.navigate("AdvancedTools")} />
      </> : null}
      {/* iOS (App Review 3.1.1/3.1.3(f)): nada sobre planos, testes ou assinatura no app. */}
      {Platform.OS !== "ios" ? <View style={styles.card}>
        <View style={styles.inline}><ShieldCheck color={activePaid || activeTrial ? colors.success : colors.warning} size={20} /><Text style={styles.cardTitle}>Sua assinatura</Text></View>
        <Text style={styles.body}>{subscription ? (planLabel[subscription.plan || ""] || subscription.plan || "Plano") : "NexJud"}</Text>
        <Text style={styles.helper}>{statusLabel}</Text>
        {subscription?.status === "trialing" && subscription.trial_end
          ? <Text style={styles.helper}>Fim do teste: {new Date(subscription.trial_end).toLocaleDateString("pt-BR")}</Text> : null}
        {activePaid && subscription?.current_period_end
          ? <Text style={styles.helper}>Acesso pago até: {new Date(subscription.current_period_end).toLocaleDateString("pt-BR")}</Text> : null}
        {activePaid && !subscription?.current_period_end
          ? <Text style={styles.helper}>Cadastro anterior sem data de vencimento; situação em revisão, sem alteração automática.</Text> : null}
        <Button label="Atualizar status da assinatura" onPress={loadProfileAndPlan} secondary />
        <Text style={styles.helper}>O plano só é ativado após confirmação do pagamento no servidor. Este aplicativo não realiza cobranças.</Text>
      </View> : null}
      {Platform.OS === "ios" ? <>
        <Text style={styles.helper}>Aplicativo gratuito para acessar sua conta NexJud. Não há compras neste aplicativo.</Text>
        <Menu label="Privacidade e IA · Revogar autorização de envio à OpenAI" onPress={revokeIosAiConsent} />
      </> : <Text style={styles.helper}>Planos e assinaturas são administrados fora deste aplicativo. Aqui você consulta apenas a situação da sua conta.</Text>}
      <Menu label="Política de Privacidade" onPress={() => open("/privacy")} />
      <Menu label="Termos de Uso" onPress={() => open("/terms")} />
      <Menu label="Excluir conta e dados" onPress={() => open("/account-deletion")} danger />
      <Menu label="Suporte" onPress={() => Linking.openURL("mailto:suporte@nexjud.com.br")} />
      <Pressable style={styles.logout} onPress={() => supabase.auth.signOut()}><LogOut color={colors.danger} size={20} /><Text style={styles.logoutText}>Sair da conta</Text></Pressable>
      <Text style={styles.disclaimer}>NexJud Companion V2 · Apoio tecnológico ao profissional do Direito.</Text>
    </ScrollView>
  )
}

function Menu({ label, onPress, danger = false }: any) {
  return <Pressable style={styles.menu} onPress={onPress}><Text style={[styles.body, danger && { color: colors.danger }]}>{label}</Text><ChevronRight color={danger ? colors.danger : colors.muted} size={20} /></Pressable>
}

function CourtAnalysisScreen({ route, navigation }: any) {
  const [cnj, setCnj] = useState(route.params?.cnj || "")
  const [thesis, setThesis] = useState("")
  const [side, setSide] = useState<"autor" | "reu" | "">("")
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<any>(null)
  const [errorText, setErrorText] = useState("")

  async function analyze(chosen?: string) {
    const processNumber = cnj.trim()
    const argument = (typeof chosen === "string" ? chosen : thesis).trim()
    if (!processNumber) return Alert.alert("Informe o processo", "Digite ou cole o número CNJ.")
    if (!(await confirmIosAiConsent())) return
    setLoading(true); setResult(null); setErrorText("")
    try {
      const { data, error } = await supabase.functions.invoke("decision-intelligence", {
        body: { cnj: processNumber, argument: argument || undefined, side: side || undefined, source: "mobile" },
      })
      if (error) throw error
      setResult(data)
    } catch (error: any) {
      const message = error?.message || "Não foi possível concluir a análise agora."
      setErrorText(message)
      Alert.alert("Análise indisponível", message)
    } finally { setLoading(false) }
  }

  const sample = result?.decisionsAnalyzed ?? result?.sampledCases ?? result?.evidence?.length ?? 0
  const found = result?.totalFound ?? result?.decisionsFound ?? sample
  const favorable = result?.adherences || result?.strengths || []
  const attention = result?.divergences || result?.risks || []
  const opportunities = result?.opportunities || result?.recommendations || []

  return <ScrollView style={styles.safe} contentContainerStyle={styles.page}>
    <Pressable onPress={() => navigation.goBack()}><Text style={styles.linkTextSmall}>← Voltar</Text></Pressable>
    <ScreenTitle eyebrow="ANÁLISE DO JUÍZO" title="Confira o contexto do seu processo" subtitle="Capa do processo, publicações oficiais do DJEN e decisões recentes do mesmo juízo, lidas contra a sua tese." />
    <View style={styles.card}>
      <TextInput style={styles.input} placeholder="Número CNJ" placeholderTextColor={colors.muted} value={cnj} onChangeText={setCnj} autoCapitalize="none" />
      <TextInput style={[styles.input, styles.textareaSmall]} placeholder="Sua tese (opcional — deixe em branco e sugerimos três)" placeholderTextColor={colors.muted} multiline value={thesis} onChangeText={setThesis} />
      <View style={styles.inline}><Text style={styles.helper}>Você representa:</Text>{(["autor", "reu"] as const).map(option => <Pressable key={option} onPress={() => setSide(option)} style={[styles.chip, side === option ? styles.chipActive : null]}><Text style={styles.body}>{option === "autor" ? "o autor" : "o réu"}</Text></Pressable>)}</View>
      <Button label={loading ? "ANALISANDO..." : "ANALISAR PROCESSO"} onPress={() => { void analyze() }} disabled={loading} icon={loading ? <ActivityIndicator color="#fff" /> : <Search color="#fff" size={18} />} />
    </View>
    {errorText ? <View style={styles.card}><View style={styles.inline}><CircleAlert color={colors.warning} size={20}/><Text style={styles.cardTitle}>Não foi possível analisar agora</Text></View><Text style={styles.helper}>{errorText}</Text></View> : null}
    {!result ? <Empty title="Comece pelo número do processo" text="Informe um CNJ para montar o dossiê do juízo com decisões publicadas no DJEN." /> : <>
      <View style={styles.metricsRow}>
        <Metric value={sample} label="Decisões lidas" icon={<Scale color={colors.primary} size={18} />} />
        <Metric value={found} label="Decisões do juízo" icon={<FileSearch color={colors.primary} size={18} />} />
        <Metric value={result?.period || "—"} label="Período" icon={<CalendarDays color={colors.primary} size={18} />} />
      </View>
      {(result?.suggestedTheses || []).length ? <View style={styles.card}>
        <Text style={styles.cardTitle}>Teses sugeridas para este caso</Text>
        {result.suggestedTheses.map((t: any, i: number) => <View key={i} style={styles.rowCard}><View style={{flex:1}}>
          <Text style={styles.eyebrow}>{t.type === "principal" ? "TESE PRINCIPAL" : t.type === "subsidiaria" ? "TESE SUBSIDIÁRIA" : "O QUE A OUTRA PARTE DEVE ALEGAR"}</Text>
          <Text style={styles.cardTitle}>{t.title}</Text>
          <Text style={styles.body}>{t.thesis}</Text>
          {t.basis ? <Text style={styles.helper}>{t.basis}</Text> : null}
          {t.scoreboard?.hasBase ? <Text style={styles.body}>Placar da vara ({t.scoreboard.total}): Procedente: {t.scoreboard.procedente} · Parcialmente procedente: {t.scoreboard.parcialmente_procedente} · Improcedente: {t.scoreboard.improcedente}{t.scoreboard.outros ? ` · Outro resultado: ${t.scoreboard.outros}` : ""}</Text> : null}
          {t.scoreboard ? <Text style={styles.helper}>Contagem de decisões publicadas do mesmo juízo. Não é chance de êxito nem previsão de resultado.</Text> : null}
          {(t.scoreboard?.decisions || []).map((d: any) => <Pressable key={d.link + (d.processNumber || "")} onPress={() => Linking.openURL(d.link)}><Text style={styles.linkTextSmall}>{d.outcomeLabel || d.outcome}{d.date ? " · " + new Date(d.date).toLocaleDateString("pt-BR") : ""}{d.processNumber ? " · " + d.processNumber : ""}</Text></Pressable>)}
          {t.type !== "risco" ? <Pressable onPress={() => { setThesis(t.thesis); void analyze(t.thesis) }}><Text style={styles.linkTextSmall}>Usar esta tese →</Text></Pressable> : null}
        </View></View>)}
      </View> : null}
      {result?.summary ? <View style={styles.card}><Text style={styles.cardTitle}>Leitura do caso</Text><Text style={styles.body}>{result.summary}</Text></View> : null}
      <AnalysisBlock title="O que favorece sua tese" items={favorable} icon={<CheckCircle2 color={colors.success} size={20} />} />
      <AnalysisBlock title="Pontos de atenção" items={attention} icon={<CircleAlert color={colors.warning} size={20} />} />
      <AnalysisBlock title="Como fortalecer o caso" items={opportunities} icon={<Sparkles color={colors.primary} size={20} />} />
      {result?.dossier ? <View style={styles.card}>
        <Text style={styles.eyebrow}>DOSSIÊ DO JUÍZO</Text>
        <Text style={styles.cardTitle}>{result.dossier.judgingBody || "Juízo não identificado"}</Text>
        <Text style={styles.helper}>{result.dossier.court ? result.dossier.court + " · " : ""}{result.dossier.decisions || 0} decisões publicadas no DJEN nos últimos {result.dossier.windowDays || 120} dias</Text>
        {result.dossier.status ? <Text style={styles.helper}>{result.dossier.status}</Text> : null}
        {Object.entries(result.dossier.outcomes || {}).length ? <Text style={styles.body}>{Object.entries(result.dossier.outcomes || {}).map(([k, n]: any) => `${result.dossier.outcomeLabels?.[k] || k}: ${n}`).join("  ·  ")}</Text> : null}
        {(result?.judgePatterns || []).map((t: string, i: number) => <Text key={"p" + i} style={styles.body}>• {t}</Text>)}
        {(result?.recurringGrounds || []).length ? <Text style={styles.cardTitle}>Fundamentos que se repetem</Text> : null}
        {(result?.recurringGrounds || []).map((t: string, i: number) => <Text key={"g" + i} style={styles.body}>• {t}</Text>)}
        {(result.dossier.items || []).slice(0, 8).map((d: any) => <Pressable key={d.id} style={styles.rowCard} onPress={() => d.link && Linking.openURL(d.link)}><FileText color={colors.primary} size={18} /><View style={{flex:1}}><Text style={styles.helper}>{d.kindLabel}{d.outcomeLabel ? " · " + d.outcomeLabel : ""}{d.date ? " · " + new Date(d.date).toLocaleDateString("pt-BR") : ""}</Text><Text style={styles.body}>{d.excerpt}</Text></View></Pressable>)}
        <Text style={styles.helper}>Resultado lido automaticamente do texto publicado. Confira cada decisão.</Text>
      </View> : null}
      {(result?.processPublications || []).length ? <View style={styles.card}>
        <Text style={styles.cardTitle}>Publicações deste processo (DJEN)</Text>
        {result.processPublications.slice(0, 6).map((d: any) => <Pressable key={d.id} style={styles.rowCard} onPress={() => d.link && Linking.openURL(d.link)}><FileText color={colors.primary} size={18} /><View style={{flex:1}}><Text style={styles.helper}>{d.kindLabel}{d.date ? " · " + new Date(d.date).toLocaleDateString("pt-BR") : ""}</Text><Text style={styles.body}>{d.excerpt}</Text>{d.deadline ? <Text style={styles.helper}>Prazo {d.deadline.description}</Text> : <Text style={styles.helper}>Prazo a confirmar — confira no tribunal.</Text>}{d.deadline ? <Pressable onPress={() => Linking.openURL(calendarUrl(`Prazo: ${d.deadline.label} · ${d.processNumber || ""}`, d.deadline.dueDate, "Prazo contado pelo NexJud a partir da publicação no DJEN. Confirme no sistema do tribunal."))}><Text style={styles.linkTextSmall}>Adicionar à agenda →</Text></Pressable> : null}</View></Pressable>)}
      </View> : null}
    </>}
    <Text style={styles.disclaimer}>Dossiê feito com publicações oficiais do DJEN (CNJ). A NexJud não prevê nem garante resultado; confira cada decisão no tribunal.</Text>
  </ScrollView>
}

function AnalysisBlock({ title, items, icon }: any) {
  const values = Array.isArray(items) ? items : []
  return <View style={styles.card}><View style={styles.inline}>{icon}<Text style={styles.cardTitle}>{title}</Text></View>{values.length ? values.map((item: any, index: number) => <Text key={index} style={styles.body}>• {typeof item === "string" ? item : item.label || item.text || JSON.stringify(item)}</Text>) : <Text style={styles.helper}>Ainda não há evidência suficiente para afirmar este ponto.</Text>}</View>
}

/**
 * "Seu Direito by NexJud" — IA jurídica gratuita dentro do NexJud Companion.
 * Spec: workspace/proactivity/ecossistema-ia-juridica-especificacao.md
 *
 * Fluxo: pergunta em linguagem comum → resposta em 3 partes com fundamento real
 * → funil "Quer a análise do seu caso?" → teste de CNJ gratuito (CourtAnalysis)
 * → lead interno (fase 1: triagem interna, sem repasse externo).
 *
 * Guardrails: disclaimer visível; nunca promete resultado, prazo ou valor;
 * pergunta sensível vai para humano, sem resposta automática; sem fonte real,
 * a function não cita lei nem decisão (o client só repassa o que veio).
 * Regra de linguagem: âncora em "seu processo"; a vara é o lugar onde ele
 * tramita — nunca "sua vara" solta.
 */
function SeuDireitoScreen({ navigation }: any) {
  const [topic, setTopic] = useState<SeuDireitoTopic | null>(null)
  const [question, setQuestion] = useState("")
  const [loading, setLoading] = useState(false)
  const [remaining, setRemaining] = useState<number | null>(null)
  const [result, setResult] = useState<SeuDireitoResult | null>(null)
  const [phase, setPhase] = useState<"ask" | "answer" | "human" | "lead" | "limit" | "done">("ask")
  const [errorText, setErrorText] = useState("")
  const [leadName, setLeadName] = useState("")
  const [leadContact, setLeadContact] = useState("")
  const [leadRegion, setLeadRegion] = useState("")
  const [leadConsent, setLeadConsent] = useState(false)
  const [leadSending, setLeadSending] = useState(false)
  const [leadError, setLeadError] = useState("")

  useEffect(() => {
    getRemainingToday().then(setRemaining).catch(() => setRemaining(FREE_DAILY_LIMIT))
    getRegisteredIdentity().then(identity => {
      if (identity) { setLeadName(identity.name); setLeadContact(identity.email) }
    }).catch(() => undefined)
    // Garante o device id anônimo (vincula as 3 perguntas gratuitas do dia).
    getAnonymousId().catch(() => undefined)
  }, [])

  const selectedTopic = SEU_DIREITO_TOPICS.find(t => t.id === topic)

  function openLead(from: "limit" | "human" | "funnel") {
    setLeadError("")
    setPhase(from === "limit" ? "limit" : "lead")
  }

  async function ask() {
    if (loading) return
    if ((remaining ?? FREE_DAILY_LIMIT) <= 0) { setPhase("limit"); return }
    if (!(await confirmIosAiConsent())) return
    setLoading(true); setErrorText(""); setResult(null)
    try {
      const answer = await askQuestion({}, { question, topic })
      setResult(answer)
      setRemaining(answer.remainingToday ?? (await getRemainingToday()))
      setPhase(answer.needsHuman ? "human" : "answer")
    } catch (error: any) {
      if (error instanceof SeuDireitoLimitError) { setPhase("limit"); return }
      const message = error?.message || "Não foi possível responder agora. Tente novamente."
      setErrorText(message)
      Alert.alert("Seu Direito indisponível", message)
    } finally { setLoading(false) }
  }

  async function sendLead() {
    if (leadSending) return
    if (!topic) { setLeadError("Escolha a área do direito do seu caso."); return }
    setLeadSending(true); setLeadError("")
    try {
      const name = leadName.trim()
      const contact = leadContact.trim()
      await submitLead({}, { name, contact, topic, region: leadRegion, questionId: result?.questionId, consent: leadConsent })
      await saveRegisteredIdentity({}, { name, email: contact.includes("@") ? contact : "" }).catch(() => undefined)
      setPhase("done")
    } catch (error: any) {
      setLeadError(error?.message || "Não foi possível enviar agora. Tente novamente.")
    } finally { setLeadSending(false) }
  }

  const leadTitle = phase === "limit"
    ? "Continue com cadastro"
    : phase === "human"
      ? "Falar com um advogado"
      : "Quer a análise do seu caso?"
  const leadSubtitle = phase === "limit"
    ? `Você usou suas ${FREE_DAILY_LIMIT} perguntas gratuitas de hoje. Deixe nome e e-mail para continuar — a triagem é interna do NexJud, sem repasse externo.`
    : "Deixe seus dados e um advogado do NexJud entra em contato. Fase 1: triagem interna, sem repasse externo."

  return (
    <ScrollView style={styles.safe} contentContainerStyle={styles.page}>
      <Pressable onPress={() => navigation.goBack()}><Text style={styles.linkTextSmall}>← Voltar</Text></Pressable>
      <ScreenTitle
        eyebrow="SEU DIREITO BY NEXJUD"
        title="Tire sua dúvida"
        subtitle="Pergunte em linguagem comum e receba uma resposta simples, com fundamento e os próximos passos. Grátis: 3 perguntas por dia, sem cadastro."
      />
      <View style={styles.inline}>
        <ShieldCheck color={colors.success} size={18} />
        <Text style={styles.helper}>
          {remaining == null ? "Carregando suas perguntas de hoje..." : `Você ainda tem ${remaining} de ${FREE_DAILY_LIMIT} perguntas gratuitas hoje.`}
        </Text>
      </View>

      {phase === "ask" || phase === "answer" ? <>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Qual é o tema da sua dúvida?</Text>
          <View style={styles.wrap}>
            {SEU_DIREITO_TOPICS.map(t => (
              <Pressable key={t.id} onPress={() => setTopic(topic === t.id ? null : t.id)} style={[styles.chip, styles.topicChip, topic === t.id ? styles.chipActive : null]}>
                <Text style={styles.body}>{t.label}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.helper}>{selectedTopic ? selectedTopic.hint : "O tema ajuda a resposta — mas você pode perguntar sem escolher."}</Text>
          <TextInput
            style={[styles.input, styles.textarea, { minHeight: 110 }]}
            placeholder="Escreva sua dúvida como você falaria. Ex.: fui demitido sem justa causa, o que recebo?"
            placeholderTextColor={colors.muted}
            multiline
            value={question}
            onChangeText={setQuestion}
          />
          <Button label={loading ? "PERGUNTANDO..." : "PERGUNTAR"} onPress={() => { void ask() }} disabled={loading || !question.trim()} icon={loading ? <ActivityIndicator color="#fff" /> : <Send color="#fff" size={18} />} />
        </View>
        {errorText ? <View style={styles.card}><View style={styles.inline}><CircleAlert color={colors.warning} size={20} /><Text style={styles.cardTitle}>Não foi possível responder agora</Text></View><Text style={styles.helper}>{errorText}</Text></View> : null}
      </> : null}

      {phase === "answer" && result?.answer ? <>
        <View style={styles.card}>
          <Text style={styles.eyebrow}>RESPOSTA · {selectedTopic?.label?.toUpperCase() || result.topic?.toUpperCase() || "GERAL"}</Text>
          <Text style={styles.cardTitle}>O que a lei diz</Text>
          <Text style={styles.body}>{result.answer.o_que_a_lei_diz}</Text>
          <Text style={styles.cardTitle}>O que isso significa no seu caso</Text>
          <Text style={styles.body}>{result.answer.o_que_significa}</Text>
          <Text style={styles.cardTitle}>Próximos passos</Text>
          <Text style={styles.body}>{result.answer.proximos_passos}</Text>
        </View>
        {result.sources.length ? <View style={styles.card}>
          <Text style={styles.cardTitle}>Fundamento</Text>
          {result.sources.map((source, index) => (
            <Pressable key={index} style={styles.rowCard} onPress={() => source.url && Linking.openURL(source.url)}>
              <FileText color={colors.primary} size={18} />
              <View style={{ flex: 1 }}>
                <Text style={styles.helper}>{source.type === "lei" ? "LEI" : "DECISÃO"}</Text>
                <Text style={styles.body}>{source.ref}</Text>
                {source.url ? <Text style={styles.linkTextSmall}>Abrir fonte →</Text> : null}
              </View>
            </Pressable>
          ))}
          <Text style={styles.helper}>Toda afirmação de direito vem com fundamento real. Sem fonte, a resposta diz que não encontrou — nunca inventa citação.</Text>
        </View> : <View style={styles.card}><Text style={styles.helper}>Não encontramos fundamento oficial para esta dúvida. Os próximos passos acima valem mesmo assim — e um advogado pode confirmar o seu caso.</Text></View>}
        <View style={styles.statusCard}>
          <Scale color={colors.primary} size={21} />
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>Quer a análise do seu caso?</Text>
            <Text style={styles.body}>Se a sua dúvida é sobre um processo em andamento, teste o número CNJ grátis: mostramos como o juízo tem decidido na vara judicial onde seu processo tramita.</Text>
          </View>
        </View>
        <Button label="TESTAR MEU PROCESSO (CNJ GRÁTIS)" onPress={() => navigation.navigate("CourtAnalysis")} icon={<Search color="#fff" size={18} />} />
        <Button label="QUERO FALAR COM UM ADVOGADO" secondary onPress={() => openLead("funnel")} icon={<MessageSquare color={colors.primary} size={18} />} />
        <Button label="FAZER OUTRA PERGUNTA" secondary onPress={() => { setPhase("ask"); setQuestion(""); setResult(null) }} />
      </> : null}

      {phase === "human" ? <>
        <View style={styles.card}>
          <View style={styles.inline}><ShieldCheck color={colors.warning} size={20} /><Text style={styles.cardTitle}>Este assunto vai para atendimento humano</Text></View>
          <Text style={styles.body}>Assuntos como criminal, violência doméstica ou urgência não recebem resposta automática. Um advogado do NexJud atende o seu caso diretamente.</Text>
          <Text style={styles.helper}>Se você está em risco imediato, ligue 190 (Polícia Militar) ou 180 (Central de Atendimento à Mulher).</Text>
        </View>
        <Button label="FALAR COM UM ADVOGADO" onPress={() => openLead("human")} icon={<MessageSquare color="#fff" size={18} />} />
        <Button label="VOLTAR" secondary onPress={() => setPhase("ask")} />
      </> : null}

      {phase === "lead" || phase === "limit" ? <>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{leadTitle}</Text>
          <Text style={styles.helper}>{leadSubtitle}</Text>
          <TextInput style={styles.input} placeholder="Seu nome" placeholderTextColor={colors.muted} value={leadName} onChangeText={setLeadName} autoCapitalize="words" />
          <TextInput style={styles.input} placeholder="E-mail ou WhatsApp" placeholderTextColor={colors.muted} value={leadContact} onChangeText={setLeadContact} autoCapitalize="none" keyboardType="email-address" />
          <View style={styles.inline}><MapPin color={colors.primary} size={18} /><Text style={styles.cardTitle}>Região</Text></View>
          <TextInput style={styles.input} placeholder="UF — ex.: SP (opcional)" placeholderTextColor={colors.muted} value={leadRegion} onChangeText={text => setLeadRegion(text.toUpperCase().slice(0, 2))} autoCapitalize="characters" maxLength={2} />
          <Text style={styles.helper}>A região e a área do direito servem para o rodízio da fase 2 (advogados por região e especialidade). No v1, a triagem é interna.</Text>
          <View style={styles.inline}><Mail color={colors.primary} size={18} /><Text style={styles.cardTitle}>Área do direito (especialidade)</Text></View>
          <View style={styles.wrap}>
            {SEU_DIREITO_TOPICS.map(t => (
              <Pressable key={t.id} onPress={() => setTopic(t.id)} style={[styles.chip, styles.topicChip, topic === t.id ? styles.chipActive : null]}>
                <Text style={styles.body}>{t.label}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable style={styles.inline} onPress={() => setLeadConsent(!leadConsent)}>
            <View style={[styles.consentBox, leadConsent ? styles.consentBoxChecked : null]}>{leadConsent ? <CheckCircle2 color="#fff" size={18} /> : null}</View>
            <Text style={[styles.helper, { flex: 1 }]}>Autorizo o NexJud a entrar em contato comigo sobre o meu caso.</Text>
          </Pressable>
          {leadError ? <Text style={styles.helper}>{leadError}</Text> : null}
          <Button label={leadSending ? "ENVIANDO..." : "ENVIAR"} onPress={() => { void sendLead() }} disabled={leadSending} icon={leadSending ? <ActivityIndicator color="#fff" /> : <Send color="#fff" size={18} />} />
        </View>
        <Button label="VOLTAR" secondary onPress={() => setPhase(result?.answer ? "answer" : "ask")} />
      </> : null}

      {phase === "done" ? <>
        <View style={styles.card}>
          <View style={styles.inline}><CheckCircle2 color={colors.success} size={20} /><Text style={styles.cardTitle}>Recebemos seu contato</Text></View>
          <Text style={styles.body}>Um advogado do NexJud vai entrar em contato com você. Seus dados ficam com o NexJud para triagem interna — sem repasse externo.</Text>
        </View>
        <Button label="TESTAR MEU PROCESSO (CNJ GRÁTIS)" onPress={() => navigation.navigate("CourtAnalysis")} icon={<Search color="#fff" size={18} />} />
        <Button label="FAZER OUTRA PERGUNTA" secondary onPress={() => { setPhase("ask"); setQuestion(""); setResult(null) }} />
      </> : null}

      <Text style={styles.disclaimer}>O Seu Direito informa e organiza — não é advogada e não substitui uma consulta jurídica. Nenhuma resposta promete resultado, prazo ou valor. Confira cada fundamento na fonte indicada.</Text>
    </ScrollView>
  )
}

function MainTabs() {
  return (
    <Tabs.Navigator screenOptions={{ headerShown: false, tabBarStyle: styles.tabBar, tabBarActiveTintColor: colors.primary, tabBarInactiveTintColor: colors.muted, tabBarLabelStyle: styles.tabLabel }}>
      <Tabs.Screen name="Início" component={HomeScreen} options={{ tabBarIcon: ({ color }) => <Home color={color} size={21} /> }} />
      <Tabs.Screen name="IA" component={ChatScreen} options={{ tabBarIcon: ({ color }) => <Brain color={color} size={21} /> }} />
      <Tabs.Screen name="Casos" component={CasesScreen} options={{ tabBarIcon: ({ color }) => <Briefcase color={color} size={21} /> }} />
      <Tabs.Screen name="Agenda" component={AgendaScreen} options={{ tabBarIcon: ({ color }) => <CalendarDays color={color} size={21} /> }} />
      <Tabs.Screen name="Perfil" component={ProfileScreen} options={{ tabBarIcon: ({ color }) => <User color={color} size={21} /> }} />
    </Tabs.Navigator>
  )
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true) })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const theme = useMemo(() => ({ ...DarkTheme, colors: { ...DarkTheme.colors, primary: colors.primary, background: colors.bg, card: colors.card, text: colors.text, border: colors.border, notification: colors.primary } }), [])
  if (!ready) return <Loader label="Iniciando NexJud..." />

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <NavigationContainer theme={theme}>
        <StatusBar style="light" />
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          {session ? <>
            <Stack.Screen name="Main" component={MainTabs} />
            <Stack.Screen name="SeuDireito" component={SeuDireitoScreen} />
            <Stack.Screen name="CourtAnalysis" component={CourtAnalysisScreen} />
            <Stack.Screen name="AdvancedTools" component={AdvancedToolsScreen} />
            <Stack.Screen name="CaseDetail" component={CaseDetailScreen} />
            <Stack.Screen name="HearingPicker" component={HearingPickerScreen} />
            <Stack.Screen name="Hearing" component={HearingScreen} />
            <Stack.Screen name="Studio" component={StudioScreen} />
            <Stack.Screen name="Scanner" component={ScannerScreen} />
            <Stack.Screen name="MeetingNote" component={MeetingNoteScreen} />
          </> : <Stack.Screen name="Login" component={LoginScreen} />}
        </Stack.Navigator>
      </NavigationContainer>
    </GestureHandlerRootView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  hearingSafe: { flex: 1, backgroundColor: "#03050A" },
  center: { alignItems: "center", justifyContent: "center" },
  page: { padding: 20, gap: 14, paddingBottom: 36 },
  pageFlex: { flex: 1, padding: 18, gap: 12 },
  loginWrap: { flex: 1, justifyContent: "center", padding: 28, gap: 13 },
  topRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  inline: { flexDirection: "row", alignItems: "center", gap: 8 },
  brandMark: { width: 68, height: 68, borderRadius: 22, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center", marginBottom: 10 },
  profileIcon: { width: 64, height: 64, borderRadius: 22, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" },
  iconButton: { width: 44, height: 44, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  eyebrow: { color: colors.primary, fontSize: 12, fontWeight: "800", letterSpacing: 1.3 },
  hero: { color: colors.text, fontSize: 30, fontWeight: "800", letterSpacing: -.6 },
  subtitle: { color: colors.muted, fontSize: 16, lineHeight: 23 },
  sectionTitle: { color: colors.text, fontSize: 18, fontWeight: "800", marginTop: 4 },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  cardTitle: { color: colors.text, fontSize: 16, fontWeight: "700" },
  body: { color: colors.text, fontSize: 15, lineHeight: 22 },
  muted: { color: colors.muted, fontSize: 14 },
  helper: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  linkText: { color: colors.primary, fontSize: 14, textAlign: "center", fontWeight: "700", paddingVertical: 8 },
  linkTextSmall: { color: colors.primary, fontSize: 14, fontWeight: "700" },
  input: { backgroundColor: colors.card, color: colors.text, borderWidth: 1, borderColor: colors.border, borderRadius: 15, paddingHorizontal: 16, paddingVertical: 14, fontSize: 15 },
  textarea: { minHeight: 170, textAlignVertical: "top" },
  textareaSmall: { minHeight: 100, textAlignVertical: "top" },
  button: { minHeight: 50, borderRadius: 15, backgroundColor: colors.primary, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  buttonText: { color: "#fff", fontWeight: "800", fontSize: 15 },
  secondaryButton: { minHeight: 50, borderRadius: 15, backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: colors.primary, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  secondaryButtonText: { color: colors.primary, fontWeight: "800", fontSize: 15 },
  disabled: { opacity: .5 },
  statusCard: { backgroundColor: colors.cardAlt, borderWidth: 1, borderColor: colors.border, borderRadius: 20, padding: 17, gap: 9, flexDirection: "row", alignItems: "center" },
  card: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 20, padding: 17, gap: 10 },
  featureCard: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 22, padding: 20, gap: 12 },
  actionGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  actionCard: { width: "48.5%", minHeight: 145, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 20, padding: 15, gap: 8 },
  actionIcon: { width: 43, height: 43, borderRadius: 14, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" },
  metricsRow: { flexDirection: "row", gap: 9 },
  metric: { flex: 1, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 17, padding: 13, gap: 5 },
  metricValue: { color: colors.text, fontSize: 22, fontWeight: "800" },
  caseCard: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 18, padding: 16 },
  rowCard: { flexDirection: "row", alignItems: "center", gap: 11, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 14 },
  empty: { alignItems: "center", justifyContent: "center", gap: 8, padding: 26, borderRadius: 18, borderWidth: 1, borderColor: colors.border, borderStyle: "dashed" },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  chip: { color: colors.muted, fontSize: 11, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 99, backgroundColor: colors.cardAlt },
  chipActive: { borderWidth: 1, borderColor: colors.primary },
  topicChip: { paddingHorizontal: 14, paddingVertical: 10, fontSize: 13, borderWidth: 1, borderColor: colors.border },
  consentBox: { width: 26, height: 26, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.cardAlt, alignItems: "center", justifyContent: "center" },
  consentBoxChecked: { borderColor: colors.primary, backgroundColor: colors.primary },
  horizontalChips: { gap: 8, paddingVertical: 3 },
  selectorChip: { maxWidth: 190, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 99, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  selectorChipActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  selectorText: { color: colors.text, fontSize: 13, fontWeight: "700" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  promptCard: { flexDirection: "row", alignItems: "center", gap: 9, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 13 },
  message: { maxWidth: "90%", borderRadius: 17, padding: 13 },
  userMessage: { alignSelf: "flex-end", backgroundColor: colors.primary },
  aiMessage: { alignSelf: "flex-start", backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  contextText: { color: colors.muted, fontSize: 11, marginTop: 8 },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, borderRadius: 18, padding: 8 },
  composerInput: { flex: 1, color: colors.text, minHeight: 40, maxHeight: 110, paddingHorizontal: 8, paddingVertical: 9 },
  sendButton: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" },
  searchBox: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 15, paddingHorizontal: 13 },
  searchInput: { flex: 1, color: colors.text, paddingVertical: 13 },
  actionRow: { flexDirection: "row", gap: 8 },
  menu: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 15, padding: 16 },
  logout: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, padding: 16 },
  logoutText: { color: colors.danger, fontWeight: "800" },
  disclaimer: { color: colors.muted, fontSize: 12, textAlign: "center", lineHeight: 18 },
  tabBar: { backgroundColor: colors.card, borderTopColor: colors.border, height: 68, paddingTop: 7, paddingBottom: 8 },
  tabLabel: { fontSize: 10, fontWeight: "800" },
  hearingPage: { padding: 22, gap: 16, paddingBottom: 50 },
  hearingTitle: { color: "#fff", fontSize: 34, fontWeight: "900" },
  hearingSubtitle: { color: colors.muted, fontSize: 17 },
  hearingBlock: { backgroundColor: "#0C101A", borderRadius: 20, borderWidth: 1, borderColor: "#20283A", padding: 20, gap: 10 },
  hearingText: { color: "#fff", fontSize: 20, lineHeight: 30 },
})
