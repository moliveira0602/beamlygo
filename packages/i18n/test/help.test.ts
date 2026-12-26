import { describe, expect, it } from 'vitest';
import { CATALOGS, LOCALES, createHelpSearch, helpArticles, type Locale } from '../src/index';

const top = (locale: Locale, q: string, n = 1) => createHelpSearch(helpArticles(locale))(q).slice(0, n).map((a) => a.id);

describe('ajuda', () => {
  it('os nomes dos botões existem em todos os idiomas', () => {
    for (const l of LOCALES) for (const a of helpArticles(l)) {
      const text = `${a.question}\n${a.answer}`;
      expect(text, `${l} ${a.id}`).not.toMatch(/\[\[|\]\]|\{\w+\}|undefined/);
      for (const [, label] of text.matchAll(/\*\*(.+?)\*\*/g)) expect(Object.values(CATALOGS[l]), `${l} ${a.id}: ${label}`).toContain(label);
    }
  });

  it.each([
    ['o projetor não mostra nada', 'noImage'], ['tela preta no projetor', 'noImage'], ['como faço para colocar a letra', 'lyrics'], ['por letra de uma musica', 'lyrics'],
    ['controlar com o telemóvel', 'phone'], ['telemovel nao liga', 'phoneFail'], ['backup', 'data'], ['cronometro', 'timer'], ['versiculo de improviso', 'quickBible'],
    ['mudar cor da letra', 'theme'], ['fundo com video', 'background'], ['logotipo', 'logo'], ['sem internet', 'offline'], ['nao consigo apagar', 'locked'], ['cifras', 'stage'],
    ['importar zip', 'importSongs'], ['atualizar', 'update'], ['hdmi', 'projector'], ['atalhos', 'keys'], ['pdf', 'program'], ['ativação', 'activation'], ['duplicar', 'reuse'],
  ])('pt-PT: «%s»', (q, id) => expect(top('pt-PT', q, 2)).toContain(id));

  it('tolera erros de escrita, falta de acentos e palavras a meio', () => {
    expect(top('pt-PT', 'projtor nao mostra', 2)).toContain('noImage');
    expect(top('pt-PT', 'telemovle', 2)).toContain('phone');
    expect(top('pt-PT', 'cronom')).toEqual(['timer']);
  });

  it('responde nos outros idiomas', () => {
    expect(top('pt-BR', 'conectar o celular', 3)).toContain('phoneFail');
    expect(top('pt-BR', 'trocar a fonte', 2)).toContain('theme');
    expect(top('en', 'projector is black', 2)).toContain('noImage');
    expect(top('en', 'use my phone as remote')).toEqual(['phone']);
    expect(top('es', 'cambiar el fondo')).toEqual(['background']);
  });

  it('sem nada parecido não inventa', () => {
    const find = createHelpSearch(helpArticles('pt-PT'));
    for (const q of ['', '   ', 'xyzwk', '???']) expect(find(q)).toEqual([]);
  });

  it('é instantânea', () => {
    const find = createHelpSearch(helpArticles('pt-PT'));
    const t = performance.now();
    for (let i = 0; i < 100; i++) find('como ligo o projetor na igreja com cabo');
    expect((performance.now() - t) / 100).toBeLessThan(10);
  });

  it('num evento não fala da igreja, e sem Bíblia não a menciona nas perguntas', () => {
    for (const l of LOCALES) {
      const list = helpArticles(l, 'event', false);
      expect(list.some((a) => ['verse', 'quickBible', 'bibles'].includes(a.id))).toBe(false);
      for (const a of list) expect(`${a.question} ${a.answer}`, `${l} ${a.id}`).not.toMatch(/(?<!\p{L})(cultos?|louvor(es)?|igreja|iglesia|alabanzas?|church|services?|worship|sermon|pregação|predicación)(?!\p{L})/iu);
    }
  });
});
