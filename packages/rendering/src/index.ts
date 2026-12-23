/** Utilitários puros de renderização (sem DOM), testáveis em Node. */

export interface FitResult {
  /** maior tamanho de fonte (px) que cabe; é `min` se nem esse couber */
  size: number;
  /** true se mesmo o tamanho mínimo transborda → o editor deve avisar/dividir o slide */
  overflow: boolean;
}

/**
 * Pesquisa binária do maior tamanho de fonte que cabe na caixa.
 * `fits(px)` é fornecido pelo chamador (no browser: mede scrollHeight/scrollWidth).
 */
export function fitFontSize(fits: (px: number) => boolean, min: number, max: number): FitResult {
  if (fits(max)) return { size: max, overflow: false };
  if (!fits(min)) return { size: min, overflow: true };
  let lo = min;
  let hi = max;
  while (hi - lo > 0.5) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  return { size: Math.floor(lo * 2) / 2, overflow: false };
}

/** Divide a letra em blocos por linha(s) em branco (mantém o comportamento do v0). */
export function splitLyrics(raw: string): string[] {
  return raw
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
}

/** Parte um bloco demasiado longo em partes com no máx. `maxLines` linhas (nunca corta uma linha). */
export function splitByLines(block: string, maxLines: number): string[] {
  const lines = block.split('\n');
  if (maxLines < 1 || lines.length <= maxLines) return [block];
  const parts: string[] = [];
  for (let i = 0; i < lines.length; i += maxLines) parts.push(lines.slice(i, i + maxLines).join('\n'));
  return parts;
}

/** Margem de segurança em % para projetores que cortam as bordas (overscan). */
export function safeArea(widthPx: number, heightPx: number, marginPct: number) {
  const m = Math.max(0, Math.min(20, marginPct)) / 100;
  return { x: Math.round(widthPx * m), y: Math.round(heightPx * m), w: Math.round(widthPx * (1 - 2 * m)), h: Math.round(heightPx * (1 - 2 * m)) };
}

export const RESOLUTIONS = {
  'fhd-16-9': { width: 1920, height: 1080 },
  'uhd-16-9': { width: 3840, height: 2160 },
  'xga-4-3': { width: 1024, height: 768 },
} as const;

export * from './themes';
