import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Check, Crown, Sparkles, Shield, Zap, Copy, Loader2 } from "lucide-react"
import { useAuth } from "@/context/AuthContext"
import { PlanType } from "@/services/subscriptionService"
import { createPixCheckout, getPixOrderStatus } from "@/services/paymentService"

const plans = [
  {
    id: "pro",
    name: "NexJud Pro",
    price: "R$ 197/mês",
    icon: Zap,
    description: "Para advogados autônomos que desejam analisar casos, teses e documentos.",
    features: ["DNA do Juiz — IA Preditiva (orientações conforme fontes)", "Análise estratégica e IA jurídica", "Simulador de audiência", "Geração de peças", "Red Team", "Casos e histórico"],
  },
  {
    id: "intelligence",
    name: "NexJud Intelligence",
    price: "R$ 397/mês",
    icon: Sparkles,
    description: "Para especialistas e escritórios que também precisam de análise jurídica aprofundada.",
    featured: true,
    features: ["Tudo do Pro, incluindo DNA do Juiz", "Legal Intelligence Engine", "War Room", "Partner Council", "Opponent Intelligence", "Tribunal Heatmap", "Relatórios e PDF executivo"],
  },
  {
    id: "enterprise",
    name: "NexJud Enterprise",
    price: "R$ 797/mês",
    icon: Shield,
    description: "Para escritórios que buscam gestão de casos e ferramentas estratégicas avançadas.",
    features: ["Tudo do Intelligence", "Litigation Strategy AI", "Enterprise Analytics", "Agenda Jurídica IA", "Alertas Inteligentes", "Módulos executivos"],
  },
  {
    id: "enterprise_plus",
    name: "Enterprise Plus",
    price: "R$ 1.497/mês",
    icon: Crown,
    description: "Para operações maiores; confirme integrações, equipe e personalização antes de contratar.",
    features: ["Tudo do Enterprise", "Multiempresa e equipe (confirmar disponibilidade)", "API e integrações (sob avaliação)", "White Label (sob avaliação)", "Suporte prioritário"],
  },
]

export default function PricingPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null)
  const [checkout, setCheckout] = useState<any>(null)
  const [taxId, setTaxId] = useState("")
  const [paymentStatus, setPaymentStatus] = useState<"pending" | "paid">("pending")
  const [paymentNotice, setPaymentNotice] = useState("")
  const [verifying, setVerifying] = useState(false)

  // Read only the authenticated customer's own order; never infer confirmation
  // from "I paid" or a locally stored checkout. The webhook controls activation.
  useEffect(() => {
    const orderId = checkout?.order?.id as string | undefined
    if (!orderId || paymentStatus === "paid") return
    let canceled = false
    const check = async () => {
      try {
        const status = await getPixOrderStatus(orderId)
        if (!canceled && status === "paid") {
          setPaymentStatus("paid")
          setPaymentNotice("Pix confirmado pela NexJud. A assinatura foi ativada.")
        }
      } catch {
        // A transient network/RLS failure must never be presented as successful payment.
      }
    }
    const interval = window.setInterval(check, 6000)
    return () => { canceled = true; window.clearInterval(interval) }
  }, [checkout?.order?.id, paymentStatus])


  async function choosePlan(plan: PlanType) {
    if (!user?.id || !user?.email) {
      navigate("/login?next=%2Fpricing")
      return
    }

    setLoadingPlan(plan)
    setPaymentNotice("")
    setPaymentStatus("pending")

    try {
      const data = await createPixCheckout({
        userId: user.id,
        plan,
        customerEmail: user.email,
        customerName: user.email,
        taxId,
      })

      setCheckout({
        plan,
        ...data,
      })

      window.scrollTo({ top: 0, behavior: "smooth" })
    } catch (error: any) {
      console.error(error)
      alert(error.message || "Erro ao gerar Pix.")
    } finally {
      setLoadingPlan(null)
    }
  }

  function copyPix() {
    const code = checkout?.brCode || checkout?.order?.br_code || ""

    if (!code) {
      alert("Código Pix não encontrado.")
      return
    }

    navigator.clipboard.writeText(code)
    alert("Pix copia e cola copiado.")
  }

  async function goDashboard() {
    const orderId = checkout?.order?.id as string | undefined
    if (!orderId) {
      setPaymentNotice("Não foi possível identificar a cobrança. Gere um novo Pix.")
      return
    }
    setVerifying(true)
    try {
      const status = await getPixOrderStatus(orderId)
      if (status === "paid") {
        window.location.href = "/dashboard"
        return
      }
      setPaymentNotice("Pagamento ainda não confirmado. Aguarde a confirmação da Woovi; não é necessário pagar novamente.")
    } catch {
      setPaymentNotice("Não foi possível verificar o Pix agora. Sua cobrança permanece pendente até confirmação.")
    } finally {
      setVerifying(false)
    }
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-7xl mx-auto p-6 lg:p-10 space-y-8">
        <section className="rounded-3xl border border-primary/30 bg-gradient-to-br from-primary/10 via-indigo-500/10 to-[#05050a] p-8 text-center">
          <h1 className="text-4xl font-bold">Escolha seu plano NexJud</h1>
          <p className="text-muted-foreground mt-3 max-w-3xl mx-auto">
            Comece com 7 dias grátis. Cada Pix confirmado corresponde a um mês de acesso ao plano escolhido. A renovação não é automática nesta modalidade.
          </p>
        </section>

        {/* Offer A / fundador: o desconto ainda NAO e aplicado automaticamente
            pelo checkout Pix abaixo (precos cheios). Nao publicar sem implementar
            ou confirmar a aplicacao manual do desconto na assinatura. */}
        <section className="rounded-3xl border border-primary/40 bg-primary/10 p-6 md:p-8">
          <p className="text-sm font-bold tracking-widest text-primary mb-2">50 VAGAS DE FUNDADOR</p>
          <h2 className="text-2xl md:text-3xl font-bold">Pro com 30% off por 3 meses · Intelligence com 20% off</h2>
          <p className="text-muted-foreground mt-3 max-w-3xl leading-relaxed">
            Quem entra como fundador paga <strong className="text-foreground">R$ 137,90/mês no Pro nos 3 primeiros meses</strong> (depois,
            R$ 197/mês) ou <strong className="text-foreground">R$ 317,60/mês no Intelligence</strong> (de R$ 397/mês, 20% off).
            A condição, dita na frente: assinar durante o trial de 7 dias e, depois de usar, deixar um depoimento
            honesto ou indicar um colega. Ainda não publicamos depoimentos nesta página — quem entra agora ajuda a
            construir essa prova, com o próprio processo.
          </p>
          <p className="text-sm text-muted-foreground mt-4">
            Antes de assinar, confira com um processo seu:{" "}
            <a href="/#consulta-gratis" className="font-semibold text-primary hover:underline">teste de CNJ grátis, sem cadastro</a>{" "}
            (dados públicos do DataJud/CNJ, sem nomes das partes).
          </p>
        </section>

        {checkout && (
          <section className="rounded-3xl border border-green-500/30 bg-green-500/5 p-6">
            <h2 className="text-2xl font-bold text-green-400">{paymentStatus === "paid" ? "Pix confirmado" : "Pix gerado com sucesso"}</h2>
            <p className="text-muted-foreground mt-2">
              {paymentStatus === "paid" ? "Pagamento confirmado. Você pode acessar o painel." : "Pague o Pix abaixo. Seu plano será liberado quando recebermos a confirmação da Woovi."}
            </p>

            <div className="grid lg:grid-cols-2 gap-6 mt-6">
              <div className="rounded-2xl bg-black/20 border border-white/5 p-5">
                <p className="text-sm text-gray-400 mb-2">Plano</p>
                <p className="text-xl font-bold">{checkout.plan}</p>

                <p className="text-sm text-gray-400 mt-5 mb-2">Pix copia e cola</p>
                <textarea
                  readOnly
                  value={checkout.brCode || checkout.order?.br_code || ""}
                  className="w-full h-32 rounded-xl bg-[#0f0f15] border border-[#2a2a35] p-4 text-sm"
                />

                {paymentNotice && <p role="status" className="text-sm text-amber-200 mt-4">{paymentNotice}</p>}
                <div className="flex flex-col sm:flex-row gap-3 mt-4">
                  <button
                    onClick={copyPix}
                    className="px-5 py-3 rounded-xl bg-primary text-white font-bold flex items-center justify-center gap-2"
                  >
                    <Copy size={18} />
                    Copiar Pix
                  </button>

                  <button
                    onClick={goDashboard}
                    disabled={verifying}
                    className="px-5 py-3 rounded-xl bg-[#171721] border border-border font-bold"
                  >
                    {verifying ? "Verificando..." : paymentStatus === "paid" ? "Acessar painel" : "Já paguei — verificar"}
                  </button>
                </div>
              </div>

              <div className="rounded-2xl bg-black/20 border border-white/5 p-5 flex items-center justify-center">
                {checkout.qrCodeImage || checkout.order?.qr_code_image ? (
                  <img
                    src={checkout.qrCodeImage || checkout.order?.qr_code_image}
                    alt="QR Code Pix"
                    className="max-w-xs rounded-xl bg-white p-3"
                  />
                ) : checkout.paymentLink || checkout.order?.payment_link ? (
                  <a
                    href={checkout.paymentLink || checkout.order?.payment_link}
                    target="_blank"
                    rel="noreferrer"
                    className="px-5 py-3 rounded-xl bg-primary text-white font-bold"
                  >
                    Abrir link de pagamento
                  </a>
                ) : (
                  <p className="text-gray-500 text-center">
                    QR Code não retornado pela Woovi. Use o Pix copia e cola.
                  </p>
                )}
              </div>
            </div>
          </section>
        )}

        <section className="rounded-2xl border border-border bg-card p-5">
          <label className="text-sm font-medium text-muted-foreground">
            CPF/CNPJ para emissão do Pix, opcional
          </label>
          <input
            value={taxId}
            onChange={(e) => setTaxId(e.target.value)}
            placeholder="Digite CPF ou CNPJ"
            className="mt-2 w-full rounded-xl bg-[#0f0f15] border border-[#2a2a35] p-4 outline-none focus:border-primary"
          />
        </section>

        <p className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-5 py-4 text-sm text-amber-100">
          Importante: este checkout gera uma cobrança Pix avulsa para um período mensal.
          Não realiza Pix Automático nem débito recorrente. A continuidade após o vencimento
          depende de nova cobrança confirmada. Consulte os termos de uso antes de pagar.
        </p>

        <section className="grid lg:grid-cols-4 gap-5">
          {plans.map((plan) => {
            const Icon = plan.icon
            const isLoading = loadingPlan === plan.id

            return (
              <div
                key={plan.id}
                className={`rounded-3xl border p-6 bg-card ${
                  plan.featured ? "border-primary shadow-2xl scale-[1.02]" : "border-border"
                }`}
              >
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center">
                    <Icon className="text-primary" />
                  </div>
                  <div>
                    <h2 className="font-bold text-xl">{plan.name}</h2>
                    {plan.featured && <p className="text-xs text-primary font-bold">MAIS RECOMENDADO</p>}
                  </div>
                </div>

                <p className="text-3xl font-bold">{plan.price}</p>
                <p className="text-sm text-muted-foreground mt-3 min-h-[60px]">{plan.description}</p>

                <button
                  onClick={() => choosePlan(plan.id as PlanType)}
                  disabled={!!loadingPlan}
                  className={`w-full mt-6 py-3 rounded-xl font-bold flex items-center justify-center gap-2 disabled:opacity-50 ${
                    plan.featured ? "bg-primary text-white" : "bg-[#171721] border border-border"
                  }`}
                >
                  {isLoading ? <Loader2 className="animate-spin" size={18} /> : null}
                  {isLoading ? "Gerando Pix..." : "Assinar com Pix"}
                </button>

                <ul className="space-y-3 mt-6 text-sm text-gray-300">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex gap-2">
                      <Check className="w-4 h-4 text-green-400 shrink-0 mt-0.5" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )
          })}
        </section>
      </div>
    </div>
  )
}
