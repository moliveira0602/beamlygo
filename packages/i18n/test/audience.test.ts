import { describe, expect, it } from 'vitest';
import { CATALOGS, translate, type Locale, type MessageKey } from '../src/index';

const CHURCH = /(?<!\p{L})(cultos?|louvor(es)?|igreja|iglesia|alabanzas?|church|services?|worship|sermon|pregação|predicación)(?!\p{L})/iu;

describe('vocabulário do modo evento', () => {
  it('não sobra nenhuma palavra de igreja em nenhum idioma', () => {
    const left: string[] = [];
    for (const locale of Object.keys(CATALOGS) as Locale[]) {
      for (const key of Object.keys(CATALOGS.en!) as MessageKey[]) {
        if (key.startsWith('aud.')) continue;
        const s = translate(locale, key, undefined, 'event').replaceAll('{service}', '');
        if (CHURCH.test(s)) left.push(`${locale} ${key}: ${s}`);
      }
    }
    expect(left).toEqual([]);
  });

  it('os textos de entrada não falam de versículos nem da Bíblia', () => {
    for (const locale of Object.keys(CATALOGS) as Locale[]) {
      for (const key of ['onb.s2', 'mode.operator.text', 'lib.empty', 'lib.emptyText', 'slide.empty', 'qf.placeholder', 'qf.emptyHint'] as MessageKey[]) {
        expect(`${key}: ${translate(locale, key, undefined, 'event')}`).not.toMatch(/bíblia|biblia(?!\p{L})|bible|vers[íi]cul|verses? (or|saved)|and verses|, verses/iu);
      }
    }
  });

  it('concorda em género e mantém a maiúscula', () => {
    expect(translate('pt-PT', 'song.new', undefined, 'event')).toBe('Nova música');
    expect(translate('pt-PT', 'nav.services', undefined, 'event')).toBe('Eventos');
    expect(translate('pt-PT', 'nav.profile', undefined, 'event')).toBe('Perfil da organização');
    expect(translate('pt-PT', 'nav.services')).toBe('Cultos');
  });
});
