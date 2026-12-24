/**
 * Beamly Sense — o "cérebro" das referências bíblicas ditas em voz alta (lógica pura, sem BD, sem rede, sem áudio).
 *
 * Recebe TEXTO (uma transcrição colada, escrita, ou no futuro devolvida por um motor de voz local) e devolve
 * propostas de passagens com um nível de confiança. Regras de integridade:
 *  - nunca inventa: só propõe o que o texto diz; quem confirma que o versículo existe é a tradução instalada;
 *  - nunca projeta: devolve candidatos, a decisão é sempre do operador;
 *  - só aceita nomes completos de livros (não abreviaturas), porque na fala corrente "de", "os" ou "ex" não são livros.
 */
import { BIBLE_BOOKS, MAX_VERSE, bookName, normalizeBibleText, type BibleLocale, type BibleRef, type VerseRange } from './bible';

export type SenseConfidence = 'high' | 'medium' | 'low';

/** Códigos (não frases) para a interface traduzir. */
export type SenseReason =
  | 'digits' // "3:16", "3,16", "3 16": números escritos
  | 'explicit_markers' // "capítulo três, versículo dezasseis"
  | 'spoken_numbers' // "três dezasseis", sem palavras a separar
  | 'chapter_only' // só o capítulo
  | 'ordinal' // "primeira de Coríntios"
  | 'list' // "versículos 28 e 31"
  | 'range'; // "4 a 7"

export interface SenseCandidate {
  ref: BibleRef;
  /** o trecho exato da transcrição que originou a proposta */
  heard: string;
  start: number;
  end: number;
  confidence: SenseConfidence;
  reasons: SenseReason[];
}

export interface SenseOptions {
  /** idiomas dos nomes dos livros a reconhecer; por omissão só português */
  locales?: BibleLocale[];
}

// ───────── números por extenso (português do Brasil e de Portugal) ─────────
const UNITS: Record<string, number> = {
  zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12,
  treze: 13, catorze: 14, quatorze: 14, quinze: 15, dezasseis: 16, dezesseis: 16, dezassete: 17, dezessete: 17, dezoito: 18, dezanove: 19, dezenove: 19,
};
const TENS: Record<string, number> = { vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, cincoenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90 };
const ORDINALS: Record<string, number> = { primeiro: 1, primeira: 1, segundo: 2, segunda: 2, terceiro: 3, terceira: 3 };
/** palavras que podem ficar entre o ordinal e o livro: "primeira CARTA DE João", "segunda carta A Timóteo", "primeiro DE Coríntios" */
const FILLERS = new Set(['a', 'de', 'do', 'da', 'dos', 'das', 'aos', 'as', 'carta', 'epistola', 'livro', 'evangelho']);
const CHAPTER_WORDS = new Set(['capitulo', 'cap']);
const VERSE_WORDS = new Set(['versiculo', 'versiculos', 'verso', 'versos', 'vers', 'v']);

interface Tok { raw: string; n: string; start: number; end: number; sep: boolean }

function tokenize(text: string): Tok[] {
  const out: Tok[] = [];
  const re = /[\p{L}\p{N}]+|[:.,;\u2013\u2014-]/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const raw = m[0];
    const sep = /^[:.,;\u2013\u2014-]$/.test(raw);
    out.push({ raw, n: sep ? raw : normalizeBibleText(raw).replace(/[^a-z0-9]/g, ''), start: m.index, end: m.index + raw.length, sep });
  }
  return out;
}

interface Num { value: number; next: number }

function below100(t: Tok[], i: number): Num | null {
  const a = t[i];
  if (!a || a.sep) return null;
  if (a.n in TENS) {
    const ten = TENS[a.n]!;
    const unit = t[i + 1]?.n === 'e' ? t[i + 2] : undefined;
    if (unit && unit.n in UNITS && UNITS[unit.n]! >= 1 && UNITS[unit.n]! <= 9) return { value: ten + UNITS[unit.n]!, next: i + 3 };
    return { value: ten, next: i + 1 };
  }
  if (a.n in UNITS) return { value: UNITS[a.n]!, next: i + 1 };
  return null;
}

/** "16", "dezasseis", "vinte e três", "cento e cinquenta". Devolve o maior número válido a partir de `i`. */
function readNumber(t: Tok[], i: number): Num | null {
  const a = t[i];
  if (!a || a.sep) return null;
  if (/^\d{1,3}$/.test(a.n)) return { value: Number(a.n), next: i + 1 };
  if (a.n === 'cem' || a.n === 'cento') {
    if (t[i + 1]?.n === 'e') {
      const rest = below100(t, i + 2);
      if (rest) return { value: 100 + rest.value, next: rest.next };
    }
    return { value: 100, next: i + 1 };
  }
  return below100(t, i);
}

// ───────── nomes de livros ─────────
/** base normalizada ("corintios", "joao") → número do livro (0 = sem número: "João", "Salmos") → id */
type NameMap = Map<string, Map<number, number>>;
const NAME_CACHE = new Map<string, NameMap>();

const EXTRA_NAMES: Array<[string, number]> = [
  ['salmo', 19], ['cantares de salomao', 22], ['cantico dos canticos', 22], ['revelacao', 66], ['atos dos apostolos', 44], ['filemon', 57],
];

function nameMap(locales: BibleLocale[]): NameMap {
  const key = locales.join(',');
  const hit = NAME_CACHE.get(key);
  if (hit) return hit;
  const map: NameMap = new Map();
  const put = (name: string, id: number) => {
    const norm = normalizeBibleText(name);
    const m = /^(\d) (.+)$/.exec(norm);
    const base = m ? m[2]! : norm;
    const numero = m ? Number(m[1]) : 0;
    if (base.replace(/ /g, '').length < 3) return; // "Jó" fica de fora: ver `bookAt`
    if (!map.has(base)) map.set(base, new Map());
    map.get(base)!.set(numero, id);
  };
  for (const b of BIBLE_BOOKS) for (const loc of locales) put(bookName(b.id, loc), b.id);
  for (const [n, id] of EXTRA_NAMES) put(n, id);
  NAME_CACHE.set(key, map);
  return map;
}

const MAX_WORDS_IN_NAME = 4;

interface BookHit { id: number; from: number; to: number; numero: number | null }

/** Livro que começa em `i` (maior nome possível), já com o ordinal que o antecede ("primeira de Coríntios"). */
function bookAt(t: Tok[], i: number, names: NameMap): BookHit | null {
  const first = t[i];
  if (!first || first.sep) return null;
  // "Jó" só com acento, para não confundir com a abreviatura "Jo" (João)
  if (first.raw.toLowerCase() === 'jó') return { id: 18, from: i, to: i + 1, numero: null };
  for (let len = Math.min(MAX_WORDS_IN_NAME, t.length - i); len >= 1; len--) {
    const slice = t.slice(i, i + len);
    if (slice.some((x) => x.sep)) continue;
    const variants = names.get(slice.map((x) => x.n).join(' '));
    if (!variants) continue;
    const ord = ordinalBefore(t, i);
    let id: number | undefined;
    let used: number | null = null;
    if (ord.numero !== null && variants.has(ord.numero)) { id = variants.get(ord.numero); used = ord.numero; }
    else id = variants.get(0); // sem número: João (Evangelho), Salmos…; livros só numerados ("Reis", "Pedro") ficam ambíguos
    if (id === undefined) return null;
    return { id, from: used !== null ? ord.from : i, to: i + len, numero: used };
  }
  return null;
}

function ordinalBefore(t: Tok[], i: number): { numero: number | null; from: number } {
  let p = i - 1;
  for (let steps = 0; p >= 0 && steps < 4; steps++, p--) {
    const x = t[p]!;
    if (x.sep) break;
    const numero = x.n in ORDINALS ? ORDINALS[x.n]! : /^[123]$/.test(x.n) ? Number(x.n) : null;
    if (numero !== null) {
      // "Evangelho SEGUNDO João" não é "2 João"
      if (t[p - 1]?.n === 'evangelho') return { numero: null, from: i };
      return { numero, from: p };
    }
    if (!FILLERS.has(x.n)) break;
  }
  return { numero: null, from: i };
}

// ───────── a localização depois do livro ─────────
const RANGE_WORDS = new Set(['a', 'ao', 'ate']);

interface Parsed { ranges: VerseRange[]; next: number; reasons: SenseReason[]; confidence: SenseConfidence }

function parseLocator(t: Tok[], at: number, bookId: number): Parsed | null {
  let j = at;
  let explicitChapter = false;
  if (t[j] && CHAPTER_WORDS.has(t[j]!.n)) { explicitChapter = true; j++; }
  const chap = readNumber(t, j);
  if (!chap || chap.value < 1 || chap.value > 150) return null;
  j = chap.next;
  const reasons: SenseReason[] = [];

  // separador ("3:16", "3,16") ou palavra ("versículo")
  let style: 'digits' | 'marker' | 'implicit' | null = null;
  const sepTok = t[j];
  if (sepTok?.sep && (sepTok.raw === ':' || sepTok.raw === '.' || sepTok.raw === ',') && readNumber(t, j + 1)) { style = 'digits'; j++; }
  else {
    let k = j;
    if (t[k]?.sep && t[k]!.raw === ',' && t[k + 1] && VERSE_WORDS.has(t[k + 1]!.n)) k++;
    if (t[k] && VERSE_WORDS.has(t[k]!.n)) { style = 'marker'; j = k + 1; }
    else if (readNumber(t, j)) style = 'implicit';
  }

  const wholeChapter = (conf: SenseConfidence): Parsed => ({
    ranges: [{ from: { c: chap.value, v: 1 }, to: { c: chap.value, v: MAX_VERSE } }], next: j, reasons: ['chapter_only'], confidence: conf,
  });
  // só o capítulo: "Salmos 23" lê-se bem; outros livros só com a palavra "capítulo"
  if (!style) return wholeChapter(explicitChapter || bookId === 19 ? 'medium' : 'low');

  const ranges: VerseRange[] = [];
  let cursor = j;
  for (let guard = 0; guard < 12; guard++) {
    const v1 = readNumber(t, cursor);
    if (!v1 || v1.value < 1 || v1.value > 176) break;
    let end = v1.value;
    let next = v1.next;
    const nx = t[next];
    if (nx && (RANGE_WORDS.has(nx.n) || (nx.sep && (nx.raw === '-' || nx.raw === '\u2013' || nx.raw === '\u2014')))) {
      let k = next + 1;
      if (nx.n === 'ate' && t[k] && (t[k]!.n === 'ao' || t[k]!.n === 'o')) k++;
      if (t[k] && VERSE_WORDS.has(t[k]!.n)) k++;
      const v2 = readNumber(t, k);
      if (v2 && v2.value >= v1.value && v2.value <= 176) { end = v2.value; next = v2.next; if (!reasons.includes('range')) reasons.push('range'); }
    }
    ranges.push({ from: { c: chap.value, v: v1.value }, to: { c: chap.value, v: end } });
    cursor = next;
    // lista: "28 e 31"
    const c = t[cursor];
    const isList = c && (c.n === 'e' || (c.sep && c.raw === ','));
    if (isList && readNumber(t, cursor + 1) && ranges.length < 8) { cursor += 1; if (!reasons.includes('list')) reasons.push('list'); continue; }
    break;
  }
  if (ranges.length === 0) return wholeChapter(explicitChapter ? 'medium' : 'low');

  const why: SenseReason[] = [style === 'digits' ? 'digits' : style === 'marker' && explicitChapter ? 'explicit_markers' : 'spoken_numbers', ...reasons];
  const confidence: SenseConfidence = style === 'digits' || (style === 'marker' && explicitChapter) ? 'high' : 'medium';
  return { ranges, next: cursor, reasons: why, confidence };
}

// ───────── API ─────────
/**
 * Procura passagens bíblicas ditas ou escritas na transcrição. Várias por frase; repetidas são juntadas.
 * Nunca valida contra uma tradução (não tem acesso): quem chama deve confirmar que existem e baixar a confiança se não.
 */
export function detectReferences(text: string, options: SenseOptions = {}): SenseCandidate[] {
  const input = text.slice(0, 20_000);
  const t = tokenize(input);
  const names = nameMap(options.locales ?? ['pt-BR', 'pt-PT']);
  const found: SenseCandidate[] = [];
  let i = 0;
  while (i < t.length) {
    const book = bookAt(t, i, names);
    if (!book) { i++; continue; }
    const loc = parseLocator(t, book.to, book.id);
    if (!loc) { i = book.to; continue; }
    const endTok = Math.max(book.to, loc.next);
    const first = t[book.from]!;
    const last = t[endTok - 1]!;
    const reasons: SenseReason[] = book.numero !== null ? ['ordinal', ...loc.reasons] : loc.reasons;
    found.push({ ref: { book: book.id, ranges: loc.ranges }, heard: input.slice(first.start, last.end), start: first.start, end: last.end, confidence: loc.confidence, reasons });
    i = endTok;
  }
  // juntar repetidas (mesma passagem dita duas vezes): fica a de maior confiança
  const rank: Record<SenseConfidence, number> = { low: 0, medium: 1, high: 2 };
  const byKey = new Map<string, SenseCandidate>();
  for (const c of found) {
    const key = JSON.stringify(c.ref);
    const prev = byKey.get(key);
    if (!prev || rank[c.confidence] > rank[prev.confidence]) byKey.set(key, c);
  }
  return [...byKey.values()].sort((a, b) => a.start - b.start);
}
