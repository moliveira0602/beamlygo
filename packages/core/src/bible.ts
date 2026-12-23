/**
 * Motor bíblico (lógica pura, sem BD): livros, referências, importação e divisão em slides.
 * Nenhum texto bíblico vive aqui nem é distribuído com o Beamly: as traduções são instaladas
 * pelo utilizador (ver `parseBibleFile`) com declaração de licença.
 */

export type BibleLocale = 'pt-PT' | 'pt-BR' | 'en' | 'es';

export interface BibleBook {
  id: number; // 1..66, ordem canónica protestante
  osis: string;
  pt: string; en: string; es: string;
  /** abreviaturas aceites (sem acentos, minúsculas); as ambíguas ficam de fora de propósito */
  aliases: string[];
}

// [osis, pt, en, es, aliases]
const RAW: Array<[string, string, string, string, string[]]> = [
  ['Gen', 'Gênesis', 'Genesis', 'Génesis', ['gn', 'gen', 'ge']],
  ['Exod', 'Êxodo', 'Exodus', 'Éxodo', ['ex', 'exo', 'exod']],
  ['Lev', 'Levítico', 'Leviticus', 'Levítico', ['lv', 'lev', 'le']],
  ['Num', 'Números', 'Numbers', 'Números', ['nm', 'num', 'nu']],
  ['Deut', 'Deuteronômio', 'Deuteronomy', 'Deuteronomio', ['dt', 'deut', 'de']],
  ['Josh', 'Josué', 'Joshua', 'Josué', ['js', 'jos', 'josh']],
  ['Judg', 'Juízes', 'Judges', 'Jueces', ['jz', 'jui', 'judg']],
  ['Ruth', 'Rute', 'Ruth', 'Rut', ['rt', 'rut', 'ru']],
  ['1Sam', '1 Samuel', '1 Samuel', '1 Samuel', ['1sm', '1sa', '1s']],
  ['2Sam', '2 Samuel', '2 Samuel', '2 Samuel', ['2sm', '2sa', '2s']],
  ['1Kgs', '1 Reis', '1 Kings', '1 Reyes', ['1rs', '1re', '1ki', '1kgs']],
  ['2Kgs', '2 Reis', '2 Kings', '2 Reyes', ['2rs', '2re', '2ki', '2kgs']],
  ['1Chr', '1 Crônicas', '1 Chronicles', '1 Crónicas', ['1cr', '1ch', '1chr']],
  ['2Chr', '2 Crônicas', '2 Chronicles', '2 Crónicas', ['2cr', '2ch', '2chr']],
  ['Ezra', 'Esdras', 'Ezra', 'Esdras', ['ed', 'esd', 'ezr']],
  ['Neh', 'Neemias', 'Nehemiah', 'Nehemías', ['ne', 'nee', 'neh']],
  ['Esth', 'Ester', 'Esther', 'Ester', ['et', 'est', 'esth']],
  ['Job', 'Jó', 'Job', 'Job', ['jb', 'job']],
  ['Ps', 'Salmos', 'Psalms', 'Salmos', ['sl', 'sal', 'ps', 'psa', 'salmo', 'psalm']],
  ['Prov', 'Provérbios', 'Proverbs', 'Proverbios', ['pv', 'pr', 'pro', 'prov']],
  ['Eccl', 'Eclesiastes', 'Ecclesiastes', 'Eclesiastés', ['ec', 'ecl', 'ecc', 'eccl', 'qo']],
  ['Song', 'Cantares', 'Song of Solomon', 'Cantares', ['ct', 'cnt', 'cant', 'sg', 'song', 'cantico dos canticos', 'song of songs', 'cantar de los cantares']],
  ['Isa', 'Isaías', 'Isaiah', 'Isaías', ['is', 'isa']],
  ['Jer', 'Jeremias', 'Jeremiah', 'Jeremías', ['jr', 'jer']],
  ['Lam', 'Lamentações', 'Lamentations', 'Lamentaciones', ['lm', 'lam']],
  ['Ezek', 'Ezequiel', 'Ezekiel', 'Ezequiel', ['ez', 'eze', 'ezek']],
  ['Dan', 'Daniel', 'Daniel', 'Daniel', ['dn', 'dan', 'da']],
  ['Hos', 'Oseias', 'Hosea', 'Oseas', ['os', 'ose', 'hos']],
  ['Joel', 'Joel', 'Joel', 'Joel', ['jl', 'joe', 'jol']],
  ['Amos', 'Amós', 'Amos', 'Amós', ['am', 'amo']],
  ['Obad', 'Obadias', 'Obadiah', 'Abdías', ['ob', 'oba', 'abd']],
  ['Jonah', 'Jonas', 'Jonah', 'Jonás', ['jon', 'jna']],
  ['Mic', 'Miqueias', 'Micah', 'Miqueas', ['mq', 'miq', 'mic']],
  ['Nah', 'Naum', 'Nahum', 'Nahúm', ['na', 'nau', 'nah']],
  ['Hab', 'Habacuque', 'Habakkuk', 'Habacuc', ['hc', 'hab']],
  ['Zeph', 'Sofonias', 'Zephaniah', 'Sofonías', ['sf', 'sof', 'zep']],
  ['Hag', 'Ageu', 'Haggai', 'Hageo', ['ag', 'age', 'hag']],
  ['Zech', 'Zacarias', 'Zechariah', 'Zacarías', ['zc', 'zac', 'zec']],
  ['Mal', 'Malaquias', 'Malachi', 'Malaquías', ['ml', 'mal']],
  ['Matt', 'Mateus', 'Matthew', 'Mateo', ['mt', 'mat', 'matt']],
  ['Mark', 'Marcos', 'Mark', 'Marcos', ['mc', 'mar', 'mrc', 'mk', 'mr']],
  ['Luke', 'Lucas', 'Luke', 'Lucas', ['lc', 'luc', 'lk']],
  ['John', 'João', 'John', 'Juan', ['jo', 'jn', 'joa', 'joh', 'jua']],
  ['Acts', 'Atos', 'Acts', 'Hechos', ['at', 'ato', 'act', 'hch', 'hec']],
  ['Rom', 'Romanos', 'Romans', 'Romanos', ['rm', 'rom', 'ro']],
  ['1Cor', '1 Coríntios', '1 Corinthians', '1 Corintios', ['1co', '1cor']],
  ['2Cor', '2 Coríntios', '2 Corinthians', '2 Corintios', ['2co', '2cor']],
  ['Gal', 'Gálatas', 'Galatians', 'Gálatas', ['gl', 'gal', 'ga']],
  ['Eph', 'Efésios', 'Ephesians', 'Efesios', ['ef', 'efe', 'eph']],
  ['Phil', 'Filipenses', 'Philippians', 'Filipenses', ['fp', 'fil', 'php', 'phil']],
  ['Col', 'Colossenses', 'Colossians', 'Colosenses', ['cl', 'col']],
  ['1Thess', '1 Tessalonicenses', '1 Thessalonians', '1 Tesalonicenses', ['1ts', '1te', '1th', '1thess']],
  ['2Thess', '2 Tessalonicenses', '2 Thessalonians', '2 Tesalonicenses', ['2ts', '2te', '2th', '2thess']],
  ['1Tim', '1 Timóteo', '1 Timothy', '1 Timoteo', ['1tm', '1ti', '1tim']],
  ['2Tim', '2 Timóteo', '2 Timothy', '2 Timoteo', ['2tm', '2ti', '2tim']],
  ['Titus', 'Tito', 'Titus', 'Tito', ['tt', 'tit']],
  ['Phlm', 'Filemom', 'Philemon', 'Filemón', ['fm', 'flm', 'file', 'phm', 'philem']],
  ['Heb', 'Hebreus', 'Hebrews', 'Hebreos', ['hb', 'heb']],
  ['Jas', 'Tiago', 'James', 'Santiago', ['tg', 'tia', 'jas', 'stg', 'sant']],
  ['1Pet', '1 Pedro', '1 Peter', '1 Pedro', ['1pe', '1pd', '1pt', '1pet']],
  ['2Pet', '2 Pedro', '2 Peter', '2 Pedro', ['2pe', '2pd', '2pt', '2pet']],
  ['1John', '1 João', '1 John', '1 Juan', ['1jo', '1jn', '1joa', '1jh']],
  ['2John', '2 João', '2 John', '2 Juan', ['2jo', '2jn', '2joa', '2jh']],
  ['3John', '3 João', '3 John', '3 Juan', ['3jo', '3jn', '3joa', '3jh']],
  ['Jude', 'Judas', 'Jude', 'Judas', ['jd', 'judas', 'jude']],
  ['Rev', 'Apocalipse', 'Revelation', 'Apocalipsis', ['ap', 'apo', 'rev', 're']],
];

export const BIBLE_BOOKS: readonly BibleBook[] = RAW.map(([osis, pt, en, es, aliases], i) => ({ id: i + 1, osis, pt, en, es, aliases }));
export const BOOK_COUNT = 66;
/** Diferenças de grafia do português europeu face ao brasileiro. */
const PT_PT: Record<number, string> = { 1: 'Génesis', 5: 'Deuteronómio', 13: '1 Crónicas', 14: '2 Crónicas', 28: 'Oseias', 66: 'Apocalipse' };
const SONG_PT_PT = 'Cântico dos Cânticos';

export function bookName(id: number, locale: BibleLocale): string {
  const b = BIBLE_BOOKS[id - 1];
  if (!b) return '';
  if (locale === 'en') return b.en;
  if (locale === 'es') return b.es;
  if (locale === 'pt-PT') return id === 22 ? SONG_PT_PT : PT_PT[id] ?? b.pt;
  return b.pt;
}

/** minúsculas, sem acentos, sem pontuação, espaços normalizados */
export function normalizeBibleText(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.\u00ba\u00b0\u00aa]/g, '').replace(/\s+/g, ' ').trim();
}

// ───────── índice de nomes ─────────
interface NameIndex { exact: Map<string, number>; accented: Map<string, number>; names: Array<[string, number]> }
let INDEX: NameIndex | null = null;
function index(): NameIndex {
  if (INDEX) return INDEX;
  const exact = new Map<string, number>();
  const accented = new Map<string, number>();
  const names: Array<[string, number]> = [];
  const put = (key: string, id: number) => { if (!exact.has(key)) exact.set(key, id); };
  // 1.º as abreviaturas explícitas (têm prioridade: "jo" é João, não o "Jó" sem acento), 2.º os nomes completos.
  for (const b of BIBLE_BOOKS) for (const a of b.aliases) put(a.replace(/^(\d) /, '$1'), b.id);
  for (const b of BIBLE_BOOKS) {
    for (const n of [b.pt, b.en, b.es, PT_PT[b.id], b.id === 22 ? SONG_PT_PT : undefined]) {
      if (!n) continue;
      const k = normalizeBibleText(n).replace(/^(\d) /, '$1');
      put(k, b.id); names.push([k, b.id]);
    }
  }
  // Desambiguação com acento: "Jó" (Job) vs "Jo" (João) — só quando o utilizador escreveu o acento.
  accented.set('jó', 18);
  INDEX = { exact, accented, names };
  return INDEX;
}

export type ResolveBook = { id: number } | { ambiguous: true } | null;
/** Nome completo, abreviatura ou prefixo único (≥ 3 letras). `numero` é o 1/2/3 de "1 João", se houver. */
export function resolveBook(name: string, numero: number | null): ResolveBook {
  const idx = index();
  const raw = name.toLowerCase().replace(/[.\u00ba\u00b0\u00aa]/g, '').replace(/\s+/g, ' ').trim();
  if (!raw) return null;
  const stripped = normalizeBibleText(name);
  const key = (numero ? `${numero}` : '') + stripped.replace(/ /g, numero ? '' : ' ');
  const keySp = (numero ? `${numero}` : '') + stripped;
  if (!numero) { const a = idx.accented.get(raw); if (a) return { id: a }; }
  const hit = idx.exact.get(keySp) ?? idx.exact.get(key);
  if (hit) return { id: hit };
  if (stripped.length >= 3) {
    const prefix = (numero ? `${numero}` : '') + stripped.replace(/ /g, '');
    const found = new Set<number>();
    for (const [n, id] of idx.names) if (n.replace(/ /g, '').startsWith(prefix)) found.add(id);
    if (found.size === 1) return { id: [...found][0]! };
    if (found.size > 1) return { ambiguous: true };
  }
  return null;
}

// ───────── referências ─────────
export const MAX_VERSE = 999;
export interface VerseRange { from: { c: number; v: number }; to: { c: number; v: number } }
export interface BibleRef { book: number; ranges: VerseRange[] }
export type ParseResult =
  | { ok: true; ref: BibleRef }
  | { ok: false; reason: 'empty' | 'unknown_book' | 'ambiguous_book' | 'incomplete' | 'bad_reference'; book?: number };

const ORDINAL: Record<string, number> = { primeiro: 1, primeira: 1, segundo: 2, segunda: 2, terceiro: 3, terceira: 3, first: 1, second: 2, third: 3, primero: 1, tercero: 3 };
const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3 };

function parseRanges(spec: string): VerseRange[] | null {
  const s = spec.replace(/\s+/g, '').replace(/[\u2013\u2014]/g, '-');
  if (!s) return null;
  const chap = (x: string) => { const n = Number(x); return Number.isInteger(n) && n >= 1 && n <= 150 ? n : NaN; };
  const vers = (x: string) => { const n = Number(x); return Number.isInteger(n) && n >= 1 && n <= 176 ? n : NaN; };
  const m = /^(\d+)(?:[:.](.+)|,(\d.*))?$/.exec(s);
  if (!m) return null;
  const chapter = chap(m[1]!);
  if (Number.isNaN(chapter)) return null;
  const rest = m[2] ?? m[3];
  if (rest === undefined) return [{ from: { c: chapter, v: 1 }, to: { c: chapter, v: MAX_VERSE } }];
  const out: VerseRange[] = [];
  for (const part of rest.split(',')) {
    const r = /^(\d+)(?:-(?:(\d+):)?(\d+))?$/.exec(part);
    if (!r) return null;
    const v1 = vers(r[1]!);
    const c2 = r[2] ? chap(r[2]) : chapter;
    const v2 = r[3] ? vers(r[3]) : v1;
    if ([v1, c2, v2].some(Number.isNaN)) return null;
    if (c2 < chapter || (c2 === chapter && v2 < v1)) return null;
    out.push({ from: { c: chapter, v: v1 }, to: { c: c2, v: v2 } });
  }
  return out;
}

/**
 * "João 3:16", "jo 3.16", "Jo 3,16", "1 Coríntios 13:4-7", "Mt 5:1-12", "Salmos 23", "Gn 1:1-2:3", "Rm 8:28,31".
 * Sem ":" ou ".", "3,16" lê-se capítulo 3 versículo 16 (uso comum em português).
 */
export function parseReference(input: string): ParseResult {
  const text = input.trim().replace(/\s+/g, ' ');
  if (!text) return { ok: false, reason: 'empty' };
  let numero: number | null = null;
  let rest = text;
  let m = /^(\d)\s*[ºo°ª.]?\s*(?=[a-zA-ZÀ-ÿ])/i.exec(rest);
  if (m) { numero = Number(m[1]); rest = rest.slice(m[0].length); }
  else if ((m = /^(iii|ii|i)\s+(?=[a-zA-ZÀ-ÿ])/i.exec(rest))) { numero = ROMAN[m[1]!.toLowerCase()]!; rest = rest.slice(m[0].length); }
  else if ((m = /^([a-zA-ZÀ-ÿ]+)\s+(?=[a-zA-ZÀ-ÿ])/.exec(rest)) && ORDINAL[normalizeBibleText(m[1]!)] !== undefined) { numero = ORDINAL[normalizeBibleText(m[1]!)]!; rest = rest.slice(m[0].length); }
  const split = /^([a-zA-ZÀ-ÿ][a-zA-ZÀ-ÿ .\u00ba]*?)\s*(\d.*)?$/.exec(rest);
  if (!split) return { ok: false, reason: 'unknown_book' };
  const book = resolveBook(split[1]!, numero);
  if (!book) return { ok: false, reason: 'unknown_book' };
  if ('ambiguous' in book) return { ok: false, reason: 'ambiguous_book' };
  if (!split[2]) return { ok: false, reason: 'incomplete', book: book.id };
  const ranges = parseRanges(split[2]);
  if (!ranges) return { ok: false, reason: 'bad_reference', book: book.id };
  return { ok: true, ref: { book: book.id, ranges } };
}

const DASH = '\u2013';
/** "João 3:16", "João 3:16-18", "Salmos 23", "Romanos 8:28,31", "Gênesis 1:1-2:3". */
export function formatReference(ref: BibleRef, locale: BibleLocale): string {
  const name = bookName(ref.book, locale);
  const parts = ref.ranges.map((r) => {
    const whole = r.from.v === 1 && r.to.v === MAX_VERSE && r.from.c === r.to.c;
    if (whole) return `${r.from.c}`;
    if (r.from.c === r.to.c) return r.from.v === r.to.v ? `${r.from.c}:${r.from.v}` : `${r.from.c}:${r.from.v}${DASH}${r.to.v}`;
    return `${r.from.c}:${r.from.v}${DASH}${r.to.c}:${r.to.v}`;
  });
  // vários intervalos no mesmo capítulo: "8:28,31"
  const sameChapter = ref.ranges.length > 1 && ref.ranges.every((r) => r.from.c === ref.ranges[0]!.from.c && r.to.c === r.from.c);
  if (sameChapter) {
    const c = ref.ranges[0]!.from.c;
    return `${name} ${c}:${ref.ranges.map((r) => (r.from.v === r.to.v ? `${r.from.v}` : `${r.from.v}${DASH}${r.to.v}`)).join(',')}`;
  }
  return `${name} ${parts.join('; ')}`;
}

// ───────── slides a partir de versículos ─────────
export interface Verse { book: number; chapter: number; verse: number; text: string }
export interface VerseChunk { verses: Verse[]; text: string; label: string }

/** Referência compacta de um grupo de versículos consecutivos ("3:16", "3:16–18", "1:31–2:3"). */
export function chunkLabel(verses: Verse[], locale: BibleLocale): string {
  const a = verses[0]!, b = verses[verses.length - 1]!;
  const name = bookName(a.book, locale);
  if (a.chapter === b.chapter) return `${name} ${a.chapter}:${a.verse}${a.verse === b.verse ? '' : `${DASH}${b.verse}`}`;
  return `${name} ${a.chapter}:${a.verse}${DASH}${b.chapter}:${b.verse}`;
}

/** Agrupa versículos seguidos em slides sem passar de `maxChars` (um versículo maior que o limite fica sozinho). */
export function chunkVerses(verses: Verse[], locale: BibleLocale, maxChars = 280): VerseChunk[] {
  const out: VerseChunk[] = [];
  let cur: Verse[] = [];
  let len = 0;
  const flush = () => { if (cur.length) { out.push({ verses: cur, text: cur.map((v) => v.text).join(' '), label: chunkLabel(cur, locale) }); cur = []; len = 0; } };
  for (const v of verses) {
    const add = v.text.length + (cur.length ? 1 : 0);
    if (cur.length && len + add > maxChars) flush();
    cur.push(v); len += v.text.length + (cur.length > 1 ? 1 : 0);
  }
  flush();
  return out;
}

// ───────── importação ─────────
export const BIBLE_LICENSES = ['public-domain', 'open', 'user-licensed'] as const;
export type BibleLicense = (typeof BIBLE_LICENSES)[number];
export interface BibleMeta { name: string; abbreviation: string; language: string; source: string; hint: string }
export interface ParsedBible { meta: BibleMeta; verses: Verse[]; format: 'beamly-json' | 'zefania' }
export type BibleParseError = 'empty' | 'too_large' | 'unknown_format' | 'bad_json' | 'bad_xml' | 'no_verses' | 'too_many_verses' | 'bad_verse';
export class BibleImportError extends Error { constructor(readonly code: BibleParseError, detail = '') { super(detail ? `${code}: ${detail}` : code); } }

export const MAX_BIBLE_BYTES = 64 * 1024 * 1024;
export const MAX_BIBLE_VERSES = 40_000;
export const MAX_VERSE_CHARS = 5000;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') { const n = e[1]!.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
/** Texto simples: sem etiquetas, entidades descodificadas, espaços normalizados. */
export function plainVerseText(s: string): string {
  const text = decodeEntities(s.replace(/<[^>]*>/g, ' '));
  let out = '';
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    // descarta controlos (\t \n \r ficam; o \s+ abaixo normaliza-os)
    if (c < 32 && c !== 9 && c !== 10 && c !== 13) continue;
    out += ch;
  }
  return out.replace(/\s+/g, ' ').trim();
}

const OSIS_TO_ID = new Map(BIBLE_BOOKS.map((b) => [b.osis.toLowerCase(), b.id]));

function pushVerse(out: Verse[], book: number, chapter: number, verse: number, raw: string) {
  if (!Number.isInteger(book) || book < 1 || book > BOOK_COUNT) throw new BibleImportError('bad_verse', `livro ${book}`);
  if (!Number.isInteger(chapter) || chapter < 1 || chapter > 150 || !Number.isInteger(verse) || verse < 1 || verse > MAX_VERSE) throw new BibleImportError('bad_verse', `${book}:${chapter}:${verse}`);
  const text = plainVerseText(raw);
  if (!text) return; // versículos vazios (p.ex. omitidos em certas edições) não são guardados
  if (text.length > MAX_VERSE_CHARS) throw new BibleImportError('bad_verse', `${book}:${chapter}:${verse} demasiado longo`);
  out.push({ book, chapter, verse, text });
  if (out.length > MAX_BIBLE_VERSES) throw new BibleImportError('too_many_verses');
}

function parseJson(text: string): ParsedBible {
  let j: any;
  try { j = JSON.parse(text); } catch { throw new BibleImportError('bad_json'); }
  if (!j || typeof j !== 'object' || j.format !== 'beamly-bible-1' || typeof j.books !== 'object' || !j.books) throw new BibleImportError('unknown_format', 'esperado format "beamly-bible-1"');
  const verses: Verse[] = [];
  for (const [bk, chapters] of Object.entries<any>(j.books)) {
    const id = /^\d+$/.test(bk) ? Number(bk) : OSIS_TO_ID.get(bk.toLowerCase());
    if (!id) throw new BibleImportError('bad_verse', `livro "${bk}"`);
    if (!chapters || typeof chapters !== 'object') throw new BibleImportError('bad_verse', `livro ${bk}`);
    for (const [ch, vs] of Object.entries<any>(chapters)) {
      if (!vs || typeof vs !== 'object') throw new BibleImportError('bad_verse', `${bk} ${ch}`);
      for (const [v, t] of Object.entries<any>(vs)) {
        if (typeof t !== 'string') throw new BibleImportError('bad_verse', `${bk} ${ch}:${v}`);
        pushVerse(verses, id, Number(ch), Number(v), t);
      }
    }
  }
  if (!verses.length) throw new BibleImportError('no_verses');
  const str = (x: unknown, max: number) => (typeof x === 'string' ? plainVerseText(x).slice(0, max) : '');
  return { format: 'beamly-json', verses, meta: { name: str(j.name, 120), abbreviation: str(j.abbreviation, 16), language: str(j.language, 12), source: str(j.source, 300), hint: str(j.license, 80) } };
}

function parseZefania(text: string): ParsedBible {
  if (!/<XMLBIBLE[\s>]/i.test(text)) throw new BibleImportError('unknown_format', 'XML sem <XMLBIBLE>');
  const verses: Verse[] = [];
  const bookRe = /<BIBLEBOOK\b([^>]*)>([\s\S]*?)<\/BIBLEBOOK>/gi;
  let bm: RegExpExecArray | null;
  let books = 0;
  while ((bm = bookRe.exec(text))) {
    books++;
    const bnumber = Number(/bnumber\s*=\s*["'](\d+)["']/i.exec(bm[1]!)?.[1]);
    const chRe = /<CHAPTER\b([^>]*)>([\s\S]*?)<\/CHAPTER>/gi;
    let cm: RegExpExecArray | null;
    while ((cm = chRe.exec(bm[2]!))) {
      const cnumber = Number(/cnumber\s*=\s*["'](\d+)["']/i.exec(cm[1]!)?.[1]);
      const vRe = /<VERS\b([^>]*)>([\s\S]*?)<\/VERS>/gi;
      let vm: RegExpExecArray | null;
      while ((vm = vRe.exec(cm[2]!))) pushVerse(verses, bnumber, cnumber, Number(/vnumber\s*=\s*["'](\d+)["']/i.exec(vm[1]!)?.[1]), vm[2]!);
    }
  }
  if (!books) throw new BibleImportError('bad_xml', 'sem <BIBLEBOOK>');
  if (!verses.length) throw new BibleImportError('no_verses');
  const info = (tag: string) => { const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(text.slice(0, 8000)); return m ? plainVerseText(m[1]!) : ''; };
  const root = /<XMLBIBLE\b([^>]*)>/i.exec(text)?.[1] ?? '';
  const attr = (n: string) => plainVerseText(new RegExp(`${n}\\s*=\\s*["']([^"']*)["']`, 'i').exec(root)?.[1] ?? '');
  return { format: 'zefania', verses, meta: { name: info('title') || attr('biblename'), abbreviation: (info('identifier') || attr('biblename')).slice(0, 16), language: (info('language') || '').slice(0, 12), source: info('publisher') || info('source'), hint: info('rights').slice(0, 80) } };
}

/** Lê um ficheiro de Bíblia (JSON "beamly-bible-1" ou Zefania XML) e valida tudo antes de tocar na BD. */
export function parseBibleFile(content: string): ParsedBible {
  if (!content || !content.trim()) throw new BibleImportError('empty');
  if (content.length > MAX_BIBLE_BYTES) throw new BibleImportError('too_large');
  const head = content.trimStart().slice(0, 200);
  if (head.startsWith('{')) return parseJson(content);
  if (head.startsWith('<')) return parseZefania(content);
  throw new BibleImportError('unknown_format');
}

/** Identificador estável: abreviatura + idioma (reimportar substitui a mesma tradução). */
export function bibleId(abbreviation: string, language: string): string {
  const slug = (s: string) => normalizeBibleText(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `${slug(abbreviation) || 'bible'}-${slug(language) || 'xx'}`;
}
