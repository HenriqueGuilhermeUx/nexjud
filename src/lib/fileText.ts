// Extração de texto no navegador (o arquivo não sai do computador do advogado).
// PDF com marcas "--- Página N ---" para a IA citar a página; DOCX e TXT direto.
// PDF escaneado (sem texto): leitura por OCR das primeiras páginas, se pedido.

export type ExtractedText = {
  text: string
  pages: number
  scanned: boolean
  ocrPages: number
}

export type ExtractOptions = {
  ocr?: boolean
  ocrMaxPages?: number
  onProgress?: (message: string) => void
}

/** Página com menos que isso de texto conta como imagem (escaneada). */
const MIN_PAGE_CHARS = 40

export function pageMarker(n: number) {
  return `--- Página ${n} ---`
}

/** Junta o texto das páginas com as marcas de página. */
export function joinPages(pages: string[]): string {
  return pages.map((t, i) => `${pageMarker(i + 1)}\n${t.replace(/[ \t]+/g, " ").trim()}`).join("\n\n")
}

/** Verdadeiro quando a maior parte das páginas não tem texto (PDF escaneado). */
export function looksScanned(pages: string[]): boolean {
  if (!pages.length) return false
  const empty = pages.filter((t) => t.replace(/\s+/g, "").length < MIN_PAGE_CHARS).length
  return empty / pages.length > 0.5
}

async function loadPdfJs() {
  const pdfjs = await import("pdfjs-dist")
  const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url")
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  return pdfjs
}

export async function extractFileText(file: File, options: ExtractOptions = {}): Promise<ExtractedText> {
  const ext = file.name.split(".").pop()?.toLowerCase() || ""
  const progress = options.onProgress || (() => {})

  if (ext === "txt" || file.type === "text/plain") {
    return { text: await file.text(), pages: 1, scanned: false, ocrPages: 0 }
  }

  if (ext === "docx") {
    progress("Lendo o documento…")
    const mammoth = (await import("mammoth")).default
    const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })
    return { text: result.value || "", pages: 1, scanned: false, ocrPages: 0 }
  }

  if (ext !== "pdf" && file.type !== "application/pdf") {
    throw new Error("Formato não suportado. Envie PDF, DOCX ou TXT.")
  }

  const pdfjs = await loadPdfJs()
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise
  const pages: string[] = []
  for (let i = 1; i <= pdf.numPages; i++) {
    if (i === 1 || i % 20 === 0) progress(`Lendo página ${i} de ${pdf.numPages}…`)
    const page = await pdf.getPage(i)
    const content = await page.getTextContent()
    pages.push(content.items.map((item: any) => ("str" in item ? item.str : "") + (item.hasEOL ? "\n" : " ")).join(""))
  }

  const scanned = looksScanned(pages)
  let ocrPages = 0
  if (scanned && options.ocr) {
    const limit = Math.min(pdf.numPages, options.ocrMaxPages ?? 30)
    const Tesseract = (await import("tesseract.js")).default
    for (let i = 1; i <= limit; i++) {
      if (pages[i - 1].replace(/\s+/g, "").length >= MIN_PAGE_CHARS) continue
      progress(`Lendo imagem da página ${i} de ${limit} (OCR)…`)
      const page = await pdf.getPage(i)
      const viewport = page.getViewport({ scale: 2 })
      const canvas = document.createElement("canvas")
      canvas.width = viewport.width
      canvas.height = viewport.height
      const context = canvas.getContext("2d")
      if (!context) continue
      await page.render({ canvasContext: context, viewport }).promise
      const result = await Tesseract.recognize(canvas, "por")
      pages[i - 1] = result.data.text || ""
      ocrPages++
    }
  }
  return { text: joinPages(pages), pages: pdf.numPages, scanned, ocrPages }
}
