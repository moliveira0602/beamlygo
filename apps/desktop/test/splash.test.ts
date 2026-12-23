import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { splashHtml, splashLang, splashStepScript } from '../src/main/splash';

const logo = readFileSync(new URL('../renderer/src/assets/beamly-logo.svg', import.meta.url), 'utf8');

describe('splash (janela de arranque)', () => {
  it('escolhe o idioma pelo locale do sistema, com inglês por omissão', () => {
    expect(['pt-PT', 'pt-BR', 'pt'].map(splashLang)).toEqual(['pt', 'pt', 'pt']);
    expect(splashLang('es-ES')).toBe('es');
    expect(['en-US', 'de-DE', '', 'fr'].map(splashLang)).toEqual(['en', 'en', 'en', 'en']);
  });

  it('é autónomo: logótipo inline, barra de progresso, sem recursos de rede nem scripts', () => {
    const html = splashHtml({ lang: 'pt', logoSvg: logo, version: '0.2.0' });
    expect(html).toContain('class="logo"');
    expect(html).toContain('aria-label="Beamly"');
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('A iniciar…');
    expect(html).toContain('v0.2.0');
    expect(html).not.toMatch(/\s(src|href)=["']https?:/i); // nada carregado da rede
    expect(html).not.toContain('<script');
    expect(html).toContain("default-src 'none'"); // CSP restritiva
  });

  it('respeita "reduzir movimento"', () => {
    expect(splashHtml({ lang: 'en', logoSvg: logo, version: '1' })).toContain('prefers-reduced-motion:reduce');
  });

  it('sem logótipo mostra o nome em vez de uma imagem partida; versão é escapada', () => {
    const html = splashHtml({ lang: 'en', logoSvg: '', version: '<img src=x onerror=alert(1)>' });
    expect(html).toContain('logo-text');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&#60;img');
  });

  it('o script de estado só escreve texto (sem HTML) e traduz cada passo', () => {
    const s = splashStepScript('es', 'server');
    expect(s).toContain('textContent');
    expect(s).not.toContain('innerHTML');
    expect(s).toContain('Iniciando el servidor local…');
    expect(splashStepScript('en', 'studio')).toContain('Opening Studio…');
  });
});
