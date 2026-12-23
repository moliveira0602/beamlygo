import { describe, expect, it } from 'vitest';
import { fitFontSize, safeArea, splitByLines, splitLyrics } from '../src/index';

describe('fitFontSize', () => {
  it('devolve o máximo se já cabe', () => expect(fitFontSize(() => true, 20, 100)).toEqual({ size: 100, overflow: false }));
  it('encontra o maior tamanho que cabe', () => {
    const r = fitFontSize((px) => px <= 63.2, 20, 100);
    expect(r.overflow).toBe(false);
    expect(r.size).toBeLessThanOrEqual(63.2);
    expect(r.size).toBeGreaterThan(62);
  });
  it('sinaliza overflow quando nem o mínimo cabe', () => expect(fitFontSize(() => false, 20, 100)).toEqual({ size: 20, overflow: true }));
});

describe('divisão de texto', () => {
  it('divide letra por linhas em branco (CRLF incluído)', () => expect(splitLyrics('A\r\nB\r\n\r\n\r\nC\n \nD')).toEqual(['A\nB', 'C', 'D']));
  it('parte blocos longos sem cortar linhas', () => expect(splitByLines('1\n2\n3\n4\n5', 2)).toEqual(['1\n2', '3\n4', '5']));
  it('não parte blocos curtos', () => expect(splitByLines('1\n2', 4)).toEqual(['1\n2']));
});

describe('safeArea', () => {
  it('aplica margem e limita a 20%', () => {
    expect(safeArea(1920, 1080, 5)).toEqual({ x: 96, y: 54, w: 1728, h: 972 });
    expect(safeArea(1000, 1000, 50).x).toBe(200);
  });
});
