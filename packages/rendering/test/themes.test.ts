import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME_ID, FONT_STACKS, THEMES, resolveTheme } from '../src';

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x! + 0.05) / (y! + 0.05); };

describe('temas do Display', () => {
  it('ids únicos, válidos e o padrão existe', () => {
    const ids = THEMES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]{1,40}$/);
    expect(ids).toContain(DEFAULT_THEME_ID);
  });
  it('só usa fontes embutidas', () => {
    for (const t of THEMES) expect(Object.keys(FONT_STACKS)).toContain(t.font);
  });
  it('resolve ids vazios ou desconhecidos para o tema clássico', () => {
    expect(resolveTheme(null).id).toBe('classico');
    expect(resolveTheme(undefined).id).toBe('classico');
    expect(resolveTheme('nao-existe').id).toBe('classico');
    expect(resolveTheme('luz').id).toBe('luz');
  });
  it('texto legível sobre o fundo liso (contraste ≥ 7:1, WCAG AAA para texto grande ≥ 4.5)', () => {
    for (const t of THEMES) {
      const bg = t.background.startsWith('#') ? t.background : '#0b1b2b'; // gradiente: pior caso é o lado mais claro (#133a4a)
      const worst = t.background.startsWith('#') ? bg : '#133a4a';
      expect(contrast(t.color, worst), t.id).toBeGreaterThanOrEqual(7);
    }
  });
});
