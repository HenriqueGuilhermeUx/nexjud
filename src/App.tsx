import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom"
import { AuthProvider, useAuth } from "@/context/AuthContext"

import Landing from "@/pages/Landing"
import Login from "@/pages/Login"
import Welcome from "@/pages/Welcome"
import Tutorial from "@/pages/Tutorial"
import PricingPage from "@/pages/PricingPage"
import UpgradePage from "@/pages/UpgradePage"
import Companion from "@/pages/Companion"
import CompanionPWA from "@/pages/CompanionPWA"
import PrivacyPolicy from "@/pages/PrivacyPolicy"
import TermsOfUse from "@/pages/TermsOfUse"
import AccountDeletion from "@/pages/AccountDeletion"
import DataDeletion from "@/pages/DataDeletion"
import Support from "@/pages/Support"
import Dashboard from "@/pages/Dashboard"
import Onboarding from "@/pages/Onboarding"
import ProcessCheck from "@/pages/ProcessCheck"
import Jurisprudence from "@/pages/Jurisprudence"
import RedTeam from "@/pages/RedTeam"
import StrategicReport from "@/pages/StrategicReport"
import HomeDashboard from "@/pages/HomeDashboard"
import MyProcesses from "@/pages/MyProcesses"
import History from "@/pages/History"
import RedTeamSimulator from "@/pages/RedTeamSimulator"
import DraftGenerator from "@/pages/DraftGenerator"
import DraftHistory from "@/pages/DraftHistory"
import JudgeSimulator from "@/pages/JudgeSimulator"
import ProcessPortfolio from "@/pages/ProcessPortfolio"
import JudgeHistory from "@/pages/JudgeHistory"
import EnterpriseCommandCenter from "@/pages/EnterpriseCommandCenter"
import WarRoomCenter from "@/pages/WarRoomCenter"
import PartnerCouncilCenter from "@/pages/PartnerCouncilCenter"
import OneClickActionsCenter from "@/pages/OneClickActionsCenter"
import OpponentDatabaseCenter from "@/pages/OpponentDatabaseCenter"
import TribunalHeatmapCenter from "@/pages/TribunalHeatmapCenter"
import LegalIntelligenceEngine from "@/pages/LegalIntelligenceEngine"
import LegalIntelligenceHistory from "@/pages/LegalIntelligenceHistory"
import LitigationStrategyCenter from "@/pages/LitigationStrategyCenter"
import ChiefLegalOfficer from "@/pages/ChiefLegalOfficer"
import AICopilot from "@/pages/AICopilot"
import AICopilotHistory from "@/pages/AICopilotHistory"
import LegalChat from "@/pages/LegalChat"
import MayaAssistant from "@/pages/MayaAssistant"
import SeuDireito from "@/pages/SeuDireito"
import { isSeuDireitoHost } from "@/utils/isSeuDireitoHost"
import KnowledgeBase from "@/pages/KnowledgeBase"
import LegalMemory from "@/pages/LegalMemory"
import LegalCases from "@/pages/LegalCases"
import LiveDossier from "@/pages/LiveDossier"
import OfficeIntelligence from "@/pages/OfficeIntelligence"
import NotificationCenter from "@/pages/NotificationCenter"
import SetupOAB from "@/pages/SetupOAB"
import JurisprudenceLibrary from "@/pages/JurisprudenceLibrary"
import Precedents from "@/pages/Precedents"
import PrecedentIntelligence from "@/pages/PrecedentIntelligence"
import CNJProcesses from "@/pages/CNJProcesses"
import DecisionIntelligence from "@/pages/DecisionIntelligence"
import Intimations from "@/pages/Intimations"
import Debtors from "@/pages/Debtors"
import CaseFileReader from "@/pages/CaseFileReader"
import PequenasCausas from "@/pages/PequenasCausas"
import PlanGate from "@/components/PlanGate"
import DocumentosAssinaturas from "@/components/DocumentosAssinaturas"
import SubscriptionGate from "@/components/SubscriptionGate"

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <div className="min-h-screen bg-[#0a0a0f] flex items-center justify-center"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#6366f1]" /></div>
  if (!user) return <Navigate to="/login" replace />
  return <>{children}</>
}

export default function App() {
  // Subdomínio próprio do Seu Direito (decisão do Henrique, 10/12): o mesmo
  // deploy serve as duas superfícies e o host decide qual aparece. No
  // subdomínio, qualquer caminho mostra o Seu Direito — a página principal
  // do NexJud não é servida ali. No domínio principal não há rota
  // /seu-direito: a superfície web do Seu Direito vive só no subdomínio.
  if (typeof window !== "undefined" && isSeuDireitoHost(window.location.hostname)) {
    return <AuthProvider><BrowserRouter><Routes>
      <Route path="*" element={<SeuDireito />} />
    </Routes></BrowserRouter></AuthProvider>
  }
  return <AuthProvider><BrowserRouter><Routes>
    <Route path="/" element={<Landing />} />
    <Route path="/companion" element={<Companion />} />
    <Route path="/app/*" element={<CompanionPWA />} />
    <Route path="/privacy" element={<PrivacyPolicy />} /><Route path="/terms" element={<TermsOfUse />} /><Route path="/support" element={<Support />} /><Route path="/account-deletion" element={<AccountDeletion />} /><Route path="/data-deletion" element={<DataDeletion />} />
    <Route path="/pequenas-causas" element={<PequenasCausas porta="seu_direito" />} /><Route path="/login" element={<Login />} /><Route path="/welcome" element={<Welcome />} /><Route path="/tutorial" element={<Tutorial />} /><Route path="/pricing" element={<PricingPage />} /><Route path="/upgrade" element={<UpgradePage />} /><Route path="onboarding" element={<Onboarding />} /><Route path="setup-oab" element={<SetupOAB />} />
    <Route path="/dashboard" element={<ProtectedRoute><SubscriptionGate><Dashboard /></SubscriptionGate></ProtectedRoute>}>
      <Route index element={<MyProcesses />} /><Route path="meus-processos" element={<MyProcesses />} /><Route path="intimacoes" element={<Intimations />} /><Route path="devedores" element={<Debtors />} /><Route path="leitura-autos" element={<CaseFileReader />} /><Route path="visao-geral" element={<HomeDashboard />} /><Route path="decision-intelligence" element={<DecisionIntelligence />} /><Route path="ai-copilot" element={<AICopilot />} /><Route path="ai-copilot-history" element={<AICopilotHistory />} /><Route path="legal-chat" element={<LegalChat />} /><Route path="maya" element={<MayaAssistant />} /><Route path="knowledge-base" element={<KnowledgeBase />} /><Route path="legal-memory" element={<LegalMemory />} /><Route path="legal-cases" element={<LegalCases />} /><Route path="live-dossier" element={<LiveDossier />} /><Route path="office-intelligence" element={<OfficeIntelligence />} /><Route path="notifications" element={<NotificationCenter />} /><Route path="onboarding" element={<Onboarding />} /><Route path="process-check" element={<ProcessCheck />} /><Route path="predictive" element={<Navigate to="/dashboard/decision-intelligence" replace />} /><Route path="jurisprudence" element={<Jurisprudence />} /><Route path="red-team" element={<RedTeam />} /><Route path="reports" element={<StrategicReport />} /><Route path="history" element={<History />} /><Route path="red-team-simulator" element={<RedTeamSimulator />} /><Route path="draft-generator" element={<DraftGenerator />} /><Route path="draft-history" element={<DraftHistory />} /><Route path="judge-simulator" element={<JudgeSimulator />} /><Route path="judge-history" element={<JudgeHistory />} /><Route path="process-portfolio" element={<ProcessPortfolio />} /><Route path="enterprise-command-center" element={<EnterpriseCommandCenter />} /><Route path="chief-legal-officer" element={<ChiefLegalOfficer />} /><Route path="jurisprudence-library" element={<JurisprudenceLibrary />} /><Route path="precedents" element={<Precedents />} /><Route path="precedent-intelligence" element={<PrecedentIntelligence />} /><Route path="cnj-processes" element={<CNJProcesses />} /><Route path="pequenas-causas" element={<PequenasCausas porta="nexjud" />} /><Route path="documentos-assinaturas" element={<DocumentosAssinaturas />} />
      <Route path="legal-intelligence-engine" element={<PlanGate requiredPlan="intelligence"><LegalIntelligenceEngine /></PlanGate>} /><Route path="legal-intelligence-history" element={<PlanGate requiredPlan="intelligence"><LegalIntelligenceHistory /></PlanGate>} /><Route path="litigation-strategy" element={<PlanGate requiredPlan="enterprise"><LitigationStrategyCenter /></PlanGate>} /><Route path="war-room" element={<WarRoomCenter />} /><Route path="partner-council" element={<PartnerCouncilCenter />} /><Route path="one-click-actions" element={<OneClickActionsCenter />} /><Route path="opponent-database" element={<OpponentDatabaseCenter />} /><Route path="tribunal-heatmap" element={<TribunalHeatmapCenter />} />
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes></BrowserRouter></AuthProvider>
}
