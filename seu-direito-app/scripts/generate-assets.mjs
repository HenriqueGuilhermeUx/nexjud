/**
 * Gera os assets do app sem nenhuma dependência (só Node + zlib).
 *
 *   node scripts/generate-assets.mjs
 *
 * Saídas:
 *   assets/icon.png           1024x1024
 *   assets/adaptive-icon.png  1024x1024 (balança dentro da zona segura)
 *   assets/splash.png         1284x2778
 *
 * Desenho: fundo azul-marinho escuro, balança da justiça dourada geométrica.
 * PNG RGBA escrito à mão (IHDR/IDAT/IEND + CRC32), com supersampling 2x
 * para as bordas ficarem suaves.
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const PASTA_ASSETS = join(RAIZ, 'assets');

// ---------------------------------------------------------------- PNG básico
const TABELA_CRC = (() => {
  const tabela = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabela[n] = c;
  }
  return tabela;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = TABELA_CRC[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(tipo, dados) {
  const tamanho = Buffer.alloc(4);
  tamanho.writeUInt32BE(dados.length, 0);
  const corpo = Buffer.concat([Buffer.from(tipo, 'ascii'), dados]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(corpo), 0);
  return Buffer.concat([tamanho, corpo, crc]);
}

function codificarPng(largura, altura, rgba) {
  const assinatura = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(largura, 0);
  ihdr.writeUInt32BE(altura, 4);
  ihdr[8] = 8; // bits por canal
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compressão
  ihdr[11] = 0; // filtro
  ihdr[12] = 0; // sem entrelaçamento

  const bruto = Buffer.alloc(altura * (1 + largura * 4));
  for (let y = 0; y < altura; y += 1) {
    const destino = y * (1 + largura * 4);
    bruto[destino] = 0; // filtro "none" na linha
    rgba.copy(bruto, destino + 1, y * largura * 4, (y + 1) * largura * 4);
  }
  const idat = deflateSync(bruto, { level: 9 });
  return Buffer.concat([
    assinatura,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ------------------------------------------------------------------- desenho
const NAVY_TOPO = [9, 26, 51]; // #091A33
const NAVY_BASE = [18, 49, 94]; // #12315E
const OURO = [201, 162, 39]; // #C9A227
const OURO_CLARO = [227, 197, 101]; // #E3C565
const OURO_ESCURO = [158, 124, 24];

class Tela {
  constructor(largura, altura, escala = 2) {
    this.largura = largura;
    this.altura = altura;
    this.escala = escala;
    this.w = largura * escala;
    this.h = altura * escala;
    this.pixels = Buffer.alloc(this.w * this.h * 4);
  }

  fundoGradiente() {
    for (let y = 0; y < this.h; y += 1) {
      const t = this.h === 1 ? 0 : y / (this.h - 1);
      const r = Math.round(NAVY_TOPO[0] + (NAVY_BASE[0] - NAVY_TOPO[0]) * t);
      const g = Math.round(NAVY_TOPO[1] + (NAVY_BASE[1] - NAVY_TOPO[1]) * t);
      const b = Math.round(NAVY_TOPO[2] + (NAVY_BASE[2] - NAVY_TOPO[2]) * t);
      for (let x = 0; x < this.w; x += 1) {
        const i = (y * this.w + x) * 4;
        this.pixels[i] = r;
        this.pixels[i + 1] = g;
        this.pixels[i + 2] = b;
        this.pixels[i + 3] = 255;
      }
    }
  }

  pintar(x, y, cor) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    this.pixels[i] = cor[0];
    this.pixels[i + 1] = cor[1];
    this.pixels[i + 2] = cor[2];
    this.pixels[i + 3] = 255;
  }

  // Coordenadas abaixo são nas medidas finais; a escala é aplicada dentro.
  retangulo(x, y, largura, altura, cor) {
    const e = this.escala;
    const x0 = Math.round(x * e);
    const y0 = Math.round(y * e);
    const x1 = Math.round((x + largura) * e);
    const y1 = Math.round((y + altura) * e);
    for (let yy = y0; yy < y1; yy += 1) {
      for (let xx = x0; xx < x1; xx += 1) this.pintar(xx, yy, cor);
    }
  }

  circulo(cx, cy, raio, cor) {
    const e = this.escala;
    const r = raio * e;
    const x0 = Math.floor((cx - raio) * e);
    const x1 = Math.ceil((cx + raio) * e);
    const y0 = Math.floor((cy - raio) * e);
    const y1 = Math.ceil((cy + raio) * e);
    for (let yy = y0; yy <= y1; yy += 1) {
      for (let xx = x0; xx <= x1; xx += 1) {
        const dx = xx - cx * e;
        const dy = yy - cy * e;
        if (dx * dx + dy * dy <= r * r) this.pintar(xx, yy, cor);
      }
    }
  }

  anel(cx, cy, raio, espessura, cor) {
    const e = this.escala;
    const rFora = raio * e;
    const rDentro = (raio - espessura) * e;
    const x0 = Math.floor((cx - raio) * e);
    const x1 = Math.ceil((cx + raio) * e);
    const y0 = Math.floor((cy - raio) * e);
    const y1 = Math.ceil((cy + raio) * e);
    for (let yy = y0; yy <= y1; yy += 1) {
      for (let xx = x0; xx <= x1; xx += 1) {
        const dx = xx - cx * e;
        const dy = yy - cy * e;
        const d2 = dx * dx + dy * dy;
        if (d2 <= rFora * rFora && d2 >= rDentro * rDentro) this.pintar(xx, yy, cor);
      }
    }
  }

  linha(x1, y1, x2, y2, espessura, cor) {
    const e = this.escala;
    const metade = (espessura * e) / 2;
    const margem = espessura;
    const minX = Math.floor((Math.min(x1, x2) - margem) * e);
    const maxX = Math.ceil((Math.max(x1, x2) + margem) * e);
    const minY = Math.floor((Math.min(y1, y2) - margem) * e);
    const maxY = Math.ceil((Math.max(y1, y2) + margem) * e);
    const ax = x1 * e;
    const ay = y1 * e;
    const bx = x2 * e;
    const by = y2 * e;
    const dx = bx - ax;
    const dy = by - ay;
    const comprimento2 = dx * dx + dy * dy || 1;
    for (let yy = minY; yy <= maxY; yy += 1) {
      for (let xx = minX; xx <= maxX; xx += 1) {
        const t = Math.max(0, Math.min(1, ((xx - ax) * dx + (yy - ay) * dy) / comprimento2));
        const px = ax + t * dx;
        const py = ay + t * dy;
        const ddx = xx - px;
        const ddy = yy - py;
        if (ddx * ddx + ddy * ddy <= metade * metade) this.pintar(xx, yy, cor);
      }
    }
  }

  /** Prato da balança: meia-elipse para baixo a partir da borda (cx, cy). */
  prato(cx, cy, raioX, raioY, cor) {
    const e = this.escala;
    const x0 = Math.floor((cx - raioX) * e);
    const x1 = Math.ceil((cx + raioX) * e);
    const y0 = Math.floor(cy * e);
    const y1 = Math.ceil((cy + raioY) * e);
    for (let yy = y0; yy <= y1; yy += 1) {
      for (let xx = x0; xx <= x1; xx += 1) {
        const nx = (xx / e - cx) / raioX;
        const ny = (yy / e - cy) / raioY;
        if (nx * nx + ny * ny <= 1) this.pintar(xx, yy, cor);
      }
    }
  }

  /** Trapézio simétrico (base da balança). */
  trapezio(cx, yTopo, larguraTopo, yBase, larguraBase, cor) {
    const e = this.escala;
    const y0 = Math.round(yTopo * e);
    const y1 = Math.round(yBase * e);
    for (let yy = y0; yy < y1; yy += 1) {
      const t = y1 === y0 ? 0 : (yy - y0) / (y1 - y0);
      const meiaLargura = ((larguraTopo + (larguraBase - larguraTopo) * t) / 2) * e;
      const x0 = Math.round(cx * e - meiaLargura);
      const x1 = Math.round(cx * e + meiaLargura);
      for (let xx = x0; xx < x1; xx += 1) this.pintar(xx, yy, cor);
    }
  }

  finalizar() {
    const { largura, altura, escala, pixels, w } = this;
    const saida = Buffer.alloc(largura * altura * 4);
    const amostras = escala * escala;
    for (let y = 0; y < altura; y += 1) {
      for (let x = 0; x < largura; x += 1) {
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        for (let dy = 0; dy < escala; dy += 1) {
          for (let dx = 0; dx < escala; dx += 1) {
            const i = ((y * escala + dy) * w + (x * escala + dx)) * 4;
            r += pixels[i];
            g += pixels[i + 1];
            b += pixels[i + 2];
            a += pixels[i + 3];
          }
        }
        const o = (y * largura + x) * 4;
        saida[o] = Math.round(r / amostras);
        saida[o + 1] = Math.round(g / amostras);
        saida[o + 2] = Math.round(b / amostras);
        saida[o + 3] = Math.round(a / amostras);
      }
    }
    return codificarPng(largura, altura, saida);
  }
}

/**
 * Balança da justiça geométrica centrada em (cx, cy).
 * `s` é a meia-largura de referência do desenho (viga vai de cx-s a cx+s).
 */
function desenharBalanca(tela, cx, cy, s) {
  const vigaY = cy - 0.62 * s;
  const pratoY = cy + 0.08 * s;
  const pratoRaioX = 0.34 * s;
  const pratoRaioY = 0.2 * s;

  // Fios e pratos (atrás da coluna)
  for (const lado of [-1, 1]) {
    const pontaX = cx + lado * s;
    tela.linha(pontaX, vigaY, pontaX - pratoRaioX, pratoY, 0.045 * s, OURO_CLARO);
    tela.linha(pontaX, vigaY, pontaX + pratoRaioX, pratoY, 0.045 * s, OURO_CLARO);
    tela.linha(pontaX, vigaY, pontaX, pratoY - 0.02 * s, 0.035 * s, OURO_CLARO);
    tela.prato(pontaX, pratoY, pratoRaioX, pratoRaioY, OURO);
    tela.retangulo(pontaX - pratoRaioX, pratoY - 0.035 * s, pratoRaioX * 2, 0.07 * s, OURO_CLARO);
  }

  // Coluna central
  tela.retangulo(cx - 0.055 * s, vigaY - 0.1 * s, 0.11 * s, 1.46 * s, OURO);
  tela.retangulo(cx - 0.055 * s, vigaY - 0.1 * s, 0.04 * s, 1.46 * s, OURO_CLARO);

  // Viga horizontal com ponteiras
  tela.retangulo(cx - s - 0.05 * s, vigaY - 0.045 * s, 2 * s + 0.1 * s, 0.09 * s, OURO);
  tela.circulo(cx - s, vigaY, 0.085 * s, OURO_CLARO);
  tela.circulo(cx + s, vigaY, 0.085 * s, OURO_CLARO);

  // Topo: esfera e losango simples
  tela.circulo(cx, vigaY - 0.24 * s, 0.11 * s, OURO_CLARO);
  tela.retangulo(cx - 0.035 * s, vigaY - 0.16 * s, 0.07 * s, 0.12 * s, OURO);

  // Base
  tela.trapezio(cx, cy + 0.72 * s, 0.34 * s, cy + 0.98 * s, 0.78 * s, OURO);
  tela.retangulo(cx - 0.52 * s, cy + 0.98 * s, 1.04 * s, 0.11 * s, OURO_CLARO);
  tela.retangulo(cx - 0.62 * s, cy + 1.09 * s, 1.24 * s, 0.09 * s, OURO_ESCURO);
}

function gerarIcone() {
  const tela = new Tela(1024, 1024);
  tela.fundoGradiente();
  tela.anel(512, 512, 430, 10, OURO_ESCURO);
  tela.anel(512, 512, 404, 4, OURO);
  desenharBalanca(tela, 512, 500, 252);
  return tela.finalizar();
}

function gerarAdaptiveIcon() {
  // Balança menor, dentro da zona segura central do ícone adaptativo.
  const tela = new Tela(1024, 1024);
  tela.fundoGradiente();
  desenharBalanca(tela, 512, 492, 205);
  return tela.finalizar();
}

function gerarSplash() {
  const tela = new Tela(1284, 2778);
  tela.fundoGradiente();
  tela.anel(642, 1180, 430, 8, OURO_ESCURO);
  tela.anel(642, 1180, 404, 3, OURO);
  desenharBalanca(tela, 642, 1168, 252);
  // Linha dourada discreta abaixo do símbolo.
  tela.retangulo(642 - 150, 1760, 300, 6, OURO);
  tela.circulo(642, 1763, 12, OURO_CLARO);
  return tela.finalizar();
}

mkdirSync(PASTA_ASSETS, { recursive: true });
const saidas = [
  ['icon.png', gerarIcone()],
  ['adaptive-icon.png', gerarAdaptiveIcon()],
  ['splash.png', gerarSplash()],
];
for (const [nome, png] of saidas) {
  writeFileSync(join(PASTA_ASSETS, nome), png);
  console.log(`${nome}: ${png.length} bytes`);
}
