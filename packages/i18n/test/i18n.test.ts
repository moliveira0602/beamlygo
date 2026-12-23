import { describe, expect, it } from 'vitest';
import { CATALOGS, LOCALES, detectLocale, translate } from '../src/index';

describe('i18n', () => {
  it('todos os idiomas têm exatamente as mesmas chaves e nenhuma vazia', () => {
    const base = Object.keys(CATALOGS.en).sort();
    for (const l of LOCALES) {
      expect(Object.keys(CATALOGS[l]).sort(), l).toEqual(base);
      for (const [k, v] of Object.entries(CATALOGS[l])) expect(v.trim(), `${l}:${k}`).not.toBe('');
    }
  });
  it('placeholders {n} preservados em todos os idiomas', () => {
    for (const l of LOCALES) for (const k of ['svc.slides', 'lib.items'] as const) expect(CATALOGS[l][k]).toContain('{n}');
  });
  it('interpola variáveis', () => expect(translate('pt-PT', 'svc.slides', { n: 3 })).toBe('3 slides'));
  it('deteta idioma', () => {
    expect(detectLocale(['pt-PT'])).toBe('pt-PT');
    expect(detectLocale(['pt-BR'])).toBe('pt-BR');
    expect(detectLocale(['es-MX'])).toBe('es');
    expect(detectLocale(['fr'])).toBe('en');
  });
});
