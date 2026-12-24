import { describe, expect, it } from 'vitest';
import { findDuplicateGroups, findSimilarSongs, parseOpenLyrics, parseSongFile, parseSongText, SongImportError, songFromText, songToSlides } from '../src/index';

const section = (id: string, text: string) => ({ id, kind: 'verse' as const, label: id, text });

describe('parseSongText', () => {
  it('reconhece marcadores em português, inglês e espanhol', () => {
    const r = parseSongText('[Verso 1]\nLinha A\nLinha B\n\n[Refrão]\nSanto 1\nSanto 2\n\nPonte:\nLetra da ponte\n\n[Chorus]\nOutro texto');
    expect(r.sections.map((s) => [s.kind, s.label])).toEqual([['verse', 'Verso 1'], ['chorus', 'Refrão'], ['bridge', 'Ponte'], ['chorus', 'Chorus']]);
    expect(r.sections[1]!.text).toBe('Santo 1\nSanto 2');
  });

  it('sem marcadores: blocos viram estrofes e um bloco repetido vira UM refrão reutilizado', () => {
    const r = parseSongText('Estrofe um\nlinha\n\nSanto, santo\nSenhor\n\nEstrofe dois\nlinha\n\nSanto, santo\nSenhor\n');
    expect(r.sections).toHaveLength(3);
    expect(r.sections.find((s) => s.text.startsWith('Santo'))?.kind).toBe('chorus');
    expect(r.order).toEqual(['s1', 's2', 's3', 's2']);
  });

  it('aceita CRLF e linhas em branco a mais; letra vazia dá erro', () => {
    expect(parseSongText('A\r\nB\r\n\r\n\r\n\r\nC').sections).toHaveLength(2);
    expect(() => parseSongText('  \n \n')).toThrow(SongImportError);
  });

  it('não confunde uma linha de letra com marcador', () => {
    const r = parseSongText('Aleluia, aleluia\nO Senhor é bom');
    expect(r.sections).toHaveLength(1);
    expect(r.sections[0]!.text).toContain('Aleluia');
  });
});

describe('songFromText', () => {
  it('só cria arranjo quando há repetições', () => {
    expect(songFromText('A\n\nB', 'x').arrangements).toEqual([]);
    expect(songFromText('A\nlinha\n\nB\nlinha\n\nA\nlinha', 'x').arrangements[0]?.order).toEqual(['s1', 's2', 's1']);
  });
});

const OL = `<?xml version="1.0" encoding="UTF-8"?>
<song xmlns="http://openlyrics.info/namespace/2009/song" version="0.8">
  <properties>
    <titles><title>Grande é o Senhor</title><title>Great is the Lord</title></titles>
    <authors><author>Maria &amp; João</author><author>Pedro</author></authors>
    <copyright>2001 Editora X</copyright><ccliNo>1234567</ccliNo><key>G</key>
    <verseOrder>v1 c1 v2 c1</verseOrder>
    <themes><theme>Adoração</theme></themes>
  </properties>
  <lyrics>
    <verse name="v1"><lines>Grande é o Senhor<br/>e digno de louvor</lines></verse>
    <verse name="c1"><lines>Santo é o seu nome<br/><chord name="G"/>para sempre</lines></verse>
    <verse name="v2"><lines><![CDATA[Fiel & verdadeiro]]><br/>Rei dos reis</lines></verse>
  </lyrics>
</song>`;

describe('parseOpenLyrics', () => {
  it('lê título, autores, direitos, tom, temas, ordem e letra (os acordes ficam, para os músicos)', () => {
    const s = parseOpenLyrics(OL);
    expect(s.title).toBe('Grande é o Senhor');
    expect(s.authors).toBe('Maria & João, Pedro');
    expect(s.copyright).toBe('2001 Editora X');
    expect(s.ccli).toBe('1234567');
    expect(s.key).toBe('G');
    expect(s.themes).toEqual(['Adoração']);
    expect(s.sections.map((x) => [x.kind, x.label])).toEqual([['verse', 'Verso 1'], ['chorus', 'Refrão'], ['verse', 'Verso 2']]);
    expect(s.sections[1]!.text).toBe('Santo é o seu nome\n[G]para sempre');
    expect(s.sections[2]!.text).toBe('Fiel & verdadeiro\nRei dos reis');
    expect(s.arrangements[0]?.order).toEqual(['s1', 's2', 's3', 's2']);
  });

  it('rejeita o que não é OpenLyrics ou não tem letra', () => {
    expect(() => parseOpenLyrics('<html></html>')).toThrow(SongImportError);
    expect(() => parseOpenLyrics('<song><lyrics><verse name="v1"><lines> </lines></verse></lyrics></song>')).toThrow(/letra/);
  });

  it('parseSongFile escolhe o formato pelo conteúdo e usa o nome do ficheiro como título do texto simples', () => {
    expect(parseSongFile('a.xml', OL).source).toBe('OpenLyrics');
    const t = parseSongFile('Quão_grande_és_tu.txt', 'Senhor meu Deus\nquando eu maravilhado');
    expect(t.title).toBe('Quão grande és tu');
    expect(() => parseSongFile('v.txt', '   ')).toThrow(SongImportError);
  });
});

describe('songToSlides', () => {
  const song = {
    title: 'Teste',
    sections: [
      { id: 's1', kind: 'verse' as const, label: 'Verso 1', text: 'a\nb\nc\nd\ne\nf' },
      { id: 's2', kind: 'chorus' as const, label: 'Refrão', text: 'x\ny' },
    ],
    arrangements: [{ id: 'a1', name: 'Domingo', order: ['s2', 's1', 's2'] }],
  };
  it('divide secções longas e nunca corta uma linha', () => {
    const slides = songToSlides(song, { maxLines: 4 });
    expect(slides.map((s) => s.text)).toEqual(['a\nb\nc\nd', 'e\nf', 'x\ny']);
    expect(slides[0]).toMatchObject({ kind: 'song', title: 'Verso 1 (1/2)', groupLabel: 'Teste' });
    expect(slides[2]!.title).toBe('Refrão');
  });
  it('segue o arranjo, repetindo o refrão, e herda o tema', () => {
    const slides = songToSlides(song, { arrangementId: 'a1', maxLines: 6, themeId: 'sober' });
    expect(slides.map((s) => s.title)).toEqual(['Refrão', 'Verso 1', 'Refrão']);
    expect(slides.every((s) => s.themeId === 'sober')).toBe(true);
  });
  it('ignora ids desconhecidos e secções vazias', () => {
    expect(songToSlides({ ...song, arrangements: [{ id: 'a1', name: 'x', order: ['zz', 's2'] }] }, { arrangementId: 'a1' })).toHaveLength(1);
  });
});

describe('duplicados', () => {
  const a = { id: '1', title: 'Grande é o Senhor', sections: [section('s1', 'Grande é o Senhor e digno de louvor na cidade do nosso Deus o seu santo monte')] };
  it('acha pelo título (sem acentos), pela letra idêntica e pela letra quase igual', () => {
    expect(findSimilarSongs({ title: 'GRANDE E O SENHOR', sections: [section('x', 'outra')] }, [a])).toEqual(['1']);
    expect(findSimilarSongs({ title: 'Outro título', sections: a.sections }, [a])).toEqual(['1']);
    const near = [section('x', 'Grande é o Senhor e digno de louvor na cidade do nosso Deus o seu santo monte, aleluia')];
    expect(findSimilarSongs({ title: 'Diferente', sections: near }, [a])).toEqual(['1']);
    expect(findSimilarSongs({ title: 'Diferente', sections: [section('x', 'Letra totalmente diferente sobre outro assunto qualquer aqui hoje sempre')] }, [a])).toEqual([]);
  });
  it('não se compara consigo própria', () => expect(findSimilarSongs(a, [a], '1')).toEqual([]));
  it('agrupa repetidas na biblioteca', () => {
    const b = { id: '2', title: 'grande e o senhor', sections: [section('s1', 'x')] };
    const c = { id: '3', title: 'Outra', sections: a.sections };
    const d = { id: '4', title: 'Única', sections: [section('s1', 'nada em comum com ninguém nesta lista de louvores')] };
    const groups = findDuplicateGroups([a, b, c, d]).map((g) => g.sort());
    expect(groups).toEqual([['1', '2', '3']]);
  });
});
