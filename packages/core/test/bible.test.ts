import { describe, expect, it } from 'vitest';
import {
  BIBLE_BOOKS, BibleImportError, bibleId, bookName, chunkVerses, formatReference, MAX_VERSE, parseBibleFile, parseReference, plainVerseText,
  type BibleRef, type Verse,
} from '../src/index';

const ok = (s: string) => { const r = parseReference(s); if (!r.ok) throw new Error(`"${s}" → ${r.reason}`); return r.ref; };
const one = (c: number, v: number, v2 = v) => ({ from: { c, v }, to: { c, v: v2 } });

describe('livros', () => {
  it('há 66 livros, ids 1..66, nomes únicos por idioma', () => {
    expect(BIBLE_BOOKS).toHaveLength(66);
    expect(BIBLE_BOOKS.map((b) => b.id)).toEqual(Array.from({ length: 66 }, (_, i) => i + 1));
    for (const k of ['pt', 'en', 'es'] as const) expect(new Set(BIBLE_BOOKS.map((b) => b[k])).size).toBe(66);
    expect(new Set(BIBLE_BOOKS.map((b) => b.osis)).size).toBe(66);
  });
  it('nomes por idioma e grafia europeia', () => {
    expect(bookName(43, 'pt-BR')).toBe('João');
    expect(bookName(1, 'pt-BR')).toBe('Gênesis');
    expect(bookName(1, 'pt-PT')).toBe('Génesis');
    expect(bookName(22, 'pt-PT')).toBe('Cântico dos Cânticos');
    expect(bookName(46, 'en')).toBe('1 Corinthians');
    expect(bookName(66, 'es')).toBe('Apocalipsis');
    expect(bookName(99, 'en')).toBe('');
  });
});

describe('parseReference', () => {
  it('formas comuns de João 3:16', () => {
    for (const s of ['João 3:16', 'joao 3:16', 'Jo 3:16', 'jo 3.16', 'Jo 3,16', 'John 3:16', 'Juan 3:16', 'JOÃO 3 : 16', 'Jn 3:16']) {
      expect(ok(s), s).toEqual({ book: 43, ranges: [one(3, 16)] });
    }
  });
  it('intervalos, listas e capítulo inteiro', () => {
    expect(ok('Mateus 5:1-12')).toEqual({ book: 40, ranges: [one(5, 1, 12)] });
    expect(ok('Mt 5:1–12')).toEqual({ book: 40, ranges: [one(5, 1, 12)] }); // travessão
    expect(ok('Romanos 8:28,31')).toEqual({ book: 45, ranges: [one(8, 28), one(8, 31)] });
    expect(ok('Rm 8:28-30,38')).toEqual({ book: 45, ranges: [one(8, 28, 30), one(8, 38)] });
    expect(ok('Salmos 23')).toEqual({ book: 19, ranges: [{ from: { c: 23, v: 1 }, to: { c: 23, v: MAX_VERSE } }] });
    expect(ok('Sl 23,1-3')).toEqual({ book: 19, ranges: [one(23, 1, 3)] });
    expect(ok('Gn 1:1-2:3')).toEqual({ book: 1, ranges: [{ from: { c: 1, v: 1 }, to: { c: 2, v: 3 } }] });
  });
  it('livros numerados em todas as grafias', () => {
    for (const s of ['1 Coríntios 13:4', '1Co 13:4', '1 co 13:4', 'I Coríntios 13:4', '1º Coríntios 13:4', '1o Corintios 13:4', 'primeira coríntios 13:4', '1 Corinthians 13:4', '1Cor 13:4', '1 Corintios 13:4']) {
      expect(ok(s), s).toEqual({ book: 46, ranges: [one(13, 4)] });
    }
    expect(ok('2 Timóteo 3:16').book).toBe(55);
    expect(ok('3 João 4').book).toBe(64);
    expect(ok('1 João 4:8').book).toBe(62);
    expect(ok('II Reis 2:11').book).toBe(12);
  });
  it('"Jó" com acento é Job; "Jo" é João; "Job" é Job', () => {
    expect(ok('Jó 1:1').book).toBe(18);
    expect(ok('Job 1:1').book).toBe(18);
    expect(ok('Jo 1:1').book).toBe(43);
  });
  it('prefixos únicos resolvem, ambíguos não', () => {
    expect(ok('genes 1:1').book).toBe(1);
    expect(ok('apoc 3:20').book).toBe(66);
    expect(ok('lament 3:22').book).toBe(25);
    expect(parseReference('jud 1')).toMatchObject({ ok: false, reason: 'ambiguous_book' });
    expect(parseReference('ma 3')).toMatchObject({ ok: false, reason: 'unknown_book' }); // curto demais
    expect(parseReference('mar 3').ok).toBe(true); // alias de Marcos
  });
  it('erros descritivos, sem inventar', () => {
    expect(parseReference('')).toEqual({ ok: false, reason: 'empty' });
    expect(parseReference('   ')).toEqual({ ok: false, reason: 'empty' });
    expect(parseReference('João')).toEqual({ ok: false, reason: 'incomplete', book: 43 });
    expect(parseReference('xyz 3:16')).toMatchObject({ ok: false, reason: 'unknown_book' });
    expect(parseReference('João 3:16-10')).toMatchObject({ ok: false, reason: 'bad_reference', book: 43 });
    expect(parseReference('João 0')).toMatchObject({ ok: false, reason: 'bad_reference' });
    expect(parseReference('João 151')).toMatchObject({ ok: false, reason: 'bad_reference' });
    expect(parseReference('João 3:177')).toMatchObject({ ok: false, reason: 'bad_reference' });
    expect(parseReference('João 3:')).toMatchObject({ ok: false });
    expect(parseReference('João 3:16-')).toMatchObject({ ok: false });
    expect(parseReference('12345')).toMatchObject({ ok: false });
  });
  it('não rebenta com lixo (sem exceções)', () => {
    for (const s of ['::::', '1', 'º', '1 ', 'Jo 3:16;;', "'; DROP TABLE x;--", 'a'.repeat(5000), '\u0000\u0001', 'Jo 3:16-17-18']) expect(() => parseReference(s)).not.toThrow();
  });
});

describe('formatReference', () => {
  it('formata conforme o idioma e faz ida e volta', () => {
    const r = ok('1 Coríntios 13:4-7');
    expect(formatReference(r, 'pt-BR')).toBe('1 Coríntios 13:4–7');
    expect(formatReference(r, 'en')).toBe('1 Corinthians 13:4–7');
    expect(formatReference(ok('Salmos 23'), 'pt-PT')).toBe('Salmos 23');
    expect(formatReference(ok('Rm 8:28,31'), 'pt-BR')).toBe('Romanos 8:28,31');
    expect(formatReference(ok('Gn 1:1-2:3'), 'pt-PT')).toBe('Génesis 1:1–2:3');
    expect(formatReference(ok('Jo 3:16'), 'es')).toBe('Juan 3:16');
    for (const s of ['João 3:16', 'Mateus 5:1-12', 'Salmos 23', 'Romanos 8:28,31', 'Gênesis 1:1-2:3']) {
      const back = parseReference(formatReference(ok(s), 'pt-BR')) as { ok: true; ref: BibleRef };
      expect(back.ok).toBe(true);
      expect(back.ref).toEqual(ok(s));
    }
  });
});

const V = (c: number, v: number, text: string, book = 43): Verse => ({ book, chapter: c, verse: v, text });
describe('chunkVerses', () => {
  it('agrupa versículos seguidos até ao limite; um versículo longo fica sozinho', () => {
    const vs = [V(3, 16, 'a'.repeat(100)), V(3, 17, 'b'.repeat(100)), V(3, 18, 'c'.repeat(100)), V(3, 19, 'd'.repeat(400)), V(3, 20, 'e'.repeat(10))];
    const c = chunkVerses(vs, 'pt-BR', 280);
    expect(c.map((x) => x.verses.map((v) => v.verse))).toEqual([[16, 17], [18], [19], [20]]);
    expect(c[0]!.label).toBe('João 3:16–17');
    expect(c[1]!.label).toBe('João 3:18');
    expect(c[0]!.text).toBe(`${'a'.repeat(100)} ${'b'.repeat(100)}`);
    expect(chunkVerses([], 'en')).toEqual([]);
  });
  it('nunca perde nem duplica versículos e passa de capítulo com rótulo correto', () => {
    const vs = Array.from({ length: 40 }, (_, i) => V(i < 20 ? 1 : 2, (i % 20) + 1, 'palavra '.repeat(8).trim(), 1));
    const c = chunkVerses(vs, 'en', 200);
    expect(c.flatMap((x) => x.verses)).toEqual(vs);
    expect(c.every((x) => x.text.length <= 200 || x.verses.length === 1)).toBe(true);
    const cross = chunkVerses([V(1, 31, 'x', 1), V(2, 1, 'y', 1)], 'en');
    expect(cross[0]!.label).toBe('Genesis 1:31–2:1');
  });
});

describe('importação', () => {
  const json = (o: unknown) => JSON.stringify(o);
  const base = { format: 'beamly-bible-1', name: 'Minha Tradução', abbreviation: 'MT', language: 'pt', source: 'teste', license: 'public-domain' };
  it('JSON com livros por número e por OSIS; texto simples', () => {
    const p = parseBibleFile(json({ ...base, books: { 43: { 3: { 16: 'Porque Deus amou o mundo.', 17: '<b>Pois</b> Deus enviou &amp; salvou.' } }, Gen: { 1: { 1: 'No princípio…' } } } }));
    expect(p.format).toBe('beamly-json');
    expect(p.meta).toMatchObject({ name: 'Minha Tradução', abbreviation: 'MT', language: 'pt', hint: 'public-domain' });
    expect(p.verses).toEqual([
      { book: 43, chapter: 3, verse: 16, text: 'Porque Deus amou o mundo.' },
      { book: 43, chapter: 3, verse: 17, text: 'Pois Deus enviou & salvou.' },
      { book: 1, chapter: 1, verse: 1, text: 'No princípio…' },
    ]);
  });
  it('Zefania XML: entidades, notas e estilos removidos', () => {
    const xml = `<?xml version="1.0"?><XMLBIBLE biblename="Teste">
      <INFORMATION><title>Bíblia de Teste</title><identifier>BT</identifier><language>POR</language><rights>Domínio público</rights></INFORMATION>
      <BIBLEBOOK bnumber="43"><CHAPTER cnumber="3">
        <VERS vnumber="16">Porque Deus <STYLE css="x">amou</STYLE> o mundo<NOTE>nota</NOTE>.</VERS>
        <VERS vnumber="17">&quot;Deus&quot; &#233; amor &#x2764;</VERS>
        <VERS vnumber="18">   </VERS>
      </CHAPTER></BIBLEBOOK></XMLBIBLE>`;
    const p = parseBibleFile(xml);
    expect(p.format).toBe('zefania');
    expect(p.meta).toMatchObject({ name: 'Bíblia de Teste', abbreviation: 'BT', language: 'POR', hint: 'Domínio público' });
    expect(p.verses.map((v) => v.text)).toEqual(['Porque Deus amou o mundo nota .', '"Deus" é amor ❤']);
    expect(p.verses).toHaveLength(2); // o versículo vazio não é guardado
  });
  it('rejeita formatos e conteúdos inválidos com códigos claros', () => {
    const err = (s: string) => { try { parseBibleFile(s); } catch (e) { return (e as BibleImportError).code; } return 'ok'; };
    expect(err('')).toBe('empty');
    expect(err('   ')).toBe('empty');
    expect(err('hello')).toBe('unknown_format');
    expect(err('{nope')).toBe('bad_json');
    expect(err(json({ format: 'outro', books: {} }))).toBe('unknown_format');
    expect(err(json({ ...base, books: {} }))).toBe('no_verses');
    expect(err(json({ ...base, books: { 99: { 1: { 1: 'x' } } } }))).toBe('bad_verse');
    expect(err(json({ ...base, books: { Foo: { 1: { 1: 'x' } } } }))).toBe('bad_verse');
    expect(err(json({ ...base, books: { 1: { 0: { 1: 'x' } } } }))).toBe('bad_verse');
    expect(err(json({ ...base, books: { 1: { 1: { 1: 5 } } } }))).toBe('bad_verse');
    expect(err(json({ ...base, books: { 1: { 1: { 1: 'x'.repeat(5001) } } } }))).toBe('bad_verse');
    expect(err('<html><body>x</body></html>')).toBe('unknown_format');
    expect(err('<XMLBIBLE></XMLBIBLE>')).toBe('bad_xml');
  });
  it('limite de versículos', () => {
    const chapter: Record<string, string> = {};
    for (let v = 1; v <= 176; v++) chapter[v] = `v${v}`;
    const books: Record<string, Record<string, Record<string, string>>> = {};
    for (let b = 1; b <= 66; b++) { books[b] = {}; for (let c = 1; c <= 4; c++) books[b]![c] = chapter; }
    // 66*4*176 = 46 464 > 40 000
    expect(() => parseBibleFile(json({ ...base, books }))).toThrowError(/too_many_verses/);
  });
  it('plainVerseText não deixa passar etiquetas nem caracteres de controlo', () => {
    expect(plainVerseText('a<script>alert(1)</script>b\u0007c')).toBe('a alert(1) bc');
    expect(plainVerseText('&lt;b&gt; &unknown; &#0;')).toBe('<b> &unknown;');
  });
  it('bibleId é estável e seguro', () => {
    expect(bibleId('ARC', 'pt')).toBe('arc-pt');
    expect(bibleId(' Nova Versão! ', 'pt-BR')).toBe('nova-versao-pt-br');
    expect(bibleId('', '')).toBe('bible-xx');
  });
});
