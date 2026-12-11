/**
 * "Documentos e assinaturas" dentro do NexJud — UI minima, sem marca
 * DocWallet. Rota /dashboard/documentos-assinaturas (App.tsx); desligada por
 * padrao: sem VITE_DOCWALLET_HIDDEN_ENABLED=true nao renderiza nada. Chama a
 * Netlify Function com o Bearer da sessao; a chave de API nunca chega aqui e
 * workspace/plano sao resolvidos no servidor. ICP exige confirmacao humana
 * explicita (checkbox) antes de enviar.
 */
import { useState } from "react";
import { getSupabaseClient } from "@/lib/supabase";
import { docWalletUiEnabled } from "../lib/docwalletHidden";

type Result = {
  signatureId: string; status: string; mode: string; plan: string;
  parties: Array<{ name: string; email: string; signUrl: string }>;
};

async function api(init?: RequestInit) {
  const client = getSupabaseClient();
  const { data } = client ? await client.auth.getSession() : { data: { session: null } };
  const token = data.session?.access_token;
  if (!token) throw new Error("Sua sessao expirou. Entre novamente.");
  const res = await fetch("/.netlify/functions/docwallet-documents", {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.message || body.error || "Nao foi possivel concluir.");
  return body;
}

export default function DocumentosAssinaturas() {
  const [title, setTitle] = useState("");
  const [contentText, setContentText] = useState("");
  const [pdfBase64, setPdfBase64] = useState<string | undefined>();
  const [filename, setFilename] = useState<string | undefined>();
  const [party, setParty] = useState({ name: "", email: "" });
  const [mode, setMode] = useState<"electronic" | "icp">("electronic");
  const [icpConfirmed, setIcpConfirmed] = useState(false);
  const [externalRef, setExternalRef] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  if (!docWalletUiEnabled()) return null;

  async function onPdf(file: File | undefined) {
    setError("");
    if (!file) { setPdfBase64(undefined); setFilename(undefined); return; }
    if (file.size > 25 * 1024 * 1024) { setError("PDF maior que 25 MB."); return; }
    const buf = new Uint8Array(await file.arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000)
      bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    setPdfBase64(btoa(bin));
    setFilename(file.name);
  }

  async function submit() {
    setError(""); setResult(null);
    if (!title.trim() || (!contentText.trim() && !pdfBase64)) { setError("Informe titulo e texto ou PDF."); return; }
    if (!party.name.trim() || !party.email.trim()) { setError("Informe nome e e-mail de quem assina."); return; }
    if (mode === "icp" && !pdfBase64) { setError("Assinatura ICP-Brasil exige anexar o PDF original (texto so vai na eletronica)."); return; }
    if (mode === "icp" && !icpConfirmed) { setError("Confirme explicitamente o envio ICP-Brasil."); return; }
    setBusy(true);
    try {
      const out = await api({
        method: "POST",
        body: JSON.stringify({
          externalRef, title: title.trim(),
          ...(pdfBase64 ? { pdfBase64, filename } : { contentText }),
          parties: [party], signatureMode: mode, icpConfirmed,
        }),
      });
      setResult(out);
      setExternalRef(crypto.randomUUID());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro inesperado.");
    } finally { setBusy(false); }
  }

  return (
    <section className="space-y-3 p-6">
      <h1 className="text-2xl font-bold">Documentos e assinaturas</h1>
      <p className="text-sm opacity-80">
        Contratos de honorarios, procuracoes e termos do cliente, com assinatura
        eletronica ou ICP-Brasil sobre o PDF enviado. Envie somente o documento
        a assinar, sem texto de processo alem dele.
      </p>
      <input className="w-full rounded border p-2 text-black" placeholder="Titulo (ex.: Contrato de honorarios)"
        value={title} onChange={(e) => setTitle(e.target.value)} />
      <textarea className="w-full rounded border p-2 text-black" rows={6}
        placeholder="Texto do documento (ou anexe o PDF abaixo)"
        value={contentText} onChange={(e) => setContentText(e.target.value)} disabled={Boolean(pdfBase64)} />
      <label className="block text-sm">
        PDF original (opcional, ate 25 MB):{" "}
        <input type="file" accept="application/pdf" onChange={(e) => void onPdf(e.target.files?.[0])} />
      </label>
      <div className="flex flex-wrap gap-2">
        <input className="flex-1 rounded border p-2 text-black" placeholder="Nome de quem assina"
          value={party.name} onChange={(e) => setParty({ ...party, name: e.target.value })} />
        <input className="flex-1 rounded border p-2 text-black" placeholder="E-mail de quem assina" type="email"
          value={party.email} onChange={(e) => setParty({ ...party, email: e.target.value })} />
        <select className="rounded border p-2 text-black" value={mode}
          onChange={(e) => { setMode(e.target.value as "electronic" | "icp"); setIcpConfirmed(false); }}>
          <option value="electronic">Eletronica</option>
          <option value="icp">ICP-Brasil</option>
        </select>
      </div>
      {mode === "icp" && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={icpConfirmed} onChange={(e) => setIcpConfirmed(e.target.checked)} />
          Confirmo que revisei este documento juridico e autorizo o envio para
          assinatura ICP-Brasil, que consome a franquia ICP do meu plano.
        </label>
      )}
      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
      {result && (
        <div className="space-y-1 text-sm">
          <p>Pedido criado ({result.mode === "icp" ? "ICP-Brasil" : "eletronica"}, status {result.status}).</p>
          {result.parties.map((p) => (
            <p key={p.signUrl}>{p.name}: <a className="underline" href={p.signUrl} target="_blank" rel="noreferrer">link de assinatura</a></p>
          ))}
        </div>
      )}
      <button className="rounded bg-indigo-600 px-4 py-2 text-white disabled:opacity-50"
        disabled={busy || (mode === "icp" && (!icpConfirmed || !pdfBase64))} onClick={() => void submit()}>
        {busy ? "Enviando..." : "Enviar para assinatura"}
      </button>
    </section>
  );
}
