import { elements, stripTags } from './markup';
import { isChord, stripChords, toChordPro } from './chords';
import type { SlideContentInput, SongData, SongSection, SongSectionKind } from '@beamly/protocol';

/** Texto sem acentos, minúsculo e sem pontuação, para comparar títulos e letras. */
const norm = (s: string): string =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

export class SongImportError extends Error {
  constructor(readonly code: 'empty' | 'no_lyrics' | 'bad_xml', message: string) { super(message); this.name = 'SongImportError'; }
}

/** Rascunho de uma música vinda de texto ou de um ficheiro, ainda sem id nem estado de uso. */
export type SongDraft = Pick<SongData, 'title' | 'authors' | 'copyright' | 'ccli' | 'key' | 'themes' | 'notes' | 'source' | 'sections' | 'arrangements'>;

const KIND_WORDS: Array<[SongSectionKind, RegExp]> = [
  ['prechorus', /^(pre[\s-]*refrao|pre[\s-]*chorus|pre[\s-]*coro|pre[\s-]*estribillo)$/],
  ['chorus', /^(refrao|chorus|coro|estribillo)$/],
  ['bridge', /^(ponte|bridge|puente)$/],
  ['verse', /^(verso|verse|estrofe|estrofa|strofe)$/],
  ['intro', /^(intro|introducao|introduction|introduccion)$/],
  ['outro', /^(final|outro|fim|coda|ending|final)$/],
  ['tag', /^(tag)$/],
];
const KIND_LABEL: Record<SongSectionKind, string> = { verse: 'Verso', chorus: 'Refrão', prechorus: 'Pré-refrão', bridge: 'Ponte', intro: 'Introdução', outro: 'Final', tag: 'Tag', other: 'Secção' };

/** Tenta ler "[Refrão]", "Verso 2:" ou "Ponte" como marcador de secção. */
function readMarker(line: string): { kind: SongSectionKind; label: string } | null {
  const raw = line.trim();
  if (!raw || raw.length > 40 || isChord(raw.replace(/^\[|\]$/g, ''))) return null;
  const bracketed = /^[[(].*[\])]$/.test(raw);
  const body = raw.replace(/^[[(]\s*/, '').replace(/\s*[\])]$/, '').replace(/\s*:$/, '').trim();
  const m = /^(.*?)(?:\s+(\d{1,2}))?$/.exec(norm(body));
  if (!m) return null;
  const word = (m[1] ?? '').trim();
  for (const [kind, re] of KIND_WORDS) {
    if (re.test(word)) {
      const original = body.replace(/\s+\d{1,2}$/, '').trim();
      const label = m[2] ? `${original} ${m[2]}` : original;
      return { kind, label: label.charAt(0).toUpperCase() + label.slice(1) };
    }
  }
  // Um nome qualquer só conta como marcador se estiver entre parênteses retos, p.ex. "[Pós-refrão]".
  if (bracketed && word.length > 0) return { kind: 'other', label: body };
  return null;
}

const uniqueIds = (n: number) => `s${n}`;

/**
 * Lê uma letra colada ou um .txt. Reconhece marcadores como [Verso 1], [Refrão], "Ponte:". Sem marcadores, cada bloco separado
 * por linha em branco é uma estrofe, e um bloco que se repete igual passa a ser UM refrão reutilizado no arranjo
 * (em vez de várias cópias para corrigir à mão).
 */
export function parseSongText(raw: string): { sections: SongSection[]; order: string[] } {
  const lines = toChordPro(raw).split('\n'); // a cifra em duas linhas passa a ChordPro antes de se aparar os espaços
  type Block = { marker: { kind: SongSectionKind; label: string } | null; lines: string[] };
  const blocks: Block[] = [];
  let cur: Block | null = null;
  const flush = () => { if (cur && cur.lines.some((l) => l.trim())) blocks.push(cur); cur = null; };
  for (const line of lines) {
    const marker = readMarker(line);
    if (marker) { flush(); cur = { marker, lines: [] }; continue; }
    if (!line.trim()) {
      // linha em branco: fecha o bloco sem marcador (um bloco COM marcador continua até ao próximo marcador ou ao fim, mas não aceita linhas vazias duplas)
      if (cur && !cur.marker) flush();
      else if (cur && cur.lines.length > 0 && cur.lines[cur.lines.length - 1] !== '') cur.lines.push('');
      continue;
    }
    if (!cur) cur = { marker: null, lines: [] };
    cur.lines.push(line.trim());
  }
  flush();
  const cleaned = blocks.map((b) => ({ marker: b.marker, text: b.lines.join('\n').trim() })).filter((b) => b.text);
  if (cleaned.length === 0) throw new SongImportError('no_lyrics', 'A letra está vazia.');

  const sections: SongSection[] = [];
  const order: string[] = [];
  const byText = new Map<string, string>(); // texto normalizado → id (só para blocos sem marcador)
  const repeats = new Map<string, number>();
  for (const b of cleaned) if (!b.marker) repeats.set(norm(b.text), (repeats.get(norm(b.text)) ?? 0) + 1);
  let verseN = 0;
  for (const b of cleaned) {
    const key = norm(b.text);
    if (!b.marker && byText.has(key)) { order.push(byText.get(key)!); continue; }
    const id = uniqueIds(sections.length + 1);
    let kind: SongSectionKind; let label: string;
    if (b.marker) { kind = b.marker.kind; label = b.marker.label; }
    else if ((repeats.get(key) ?? 0) > 1) { kind = 'chorus'; label = KIND_LABEL.chorus; }
    else { kind = 'verse'; verseN += 1; label = `${KIND_LABEL.verse} ${verseN}`; }
    sections.push({ id, kind, label, text: b.text });
    order.push(id);
    if (!b.marker) byText.set(key, id);
  }
  return { sections, order };
}

/** Constrói uma música a partir de texto simples. O título vem do nome do ficheiro quando não é dado. */
export function songFromText(raw: string, title: string): SongDraft {
  const { sections, order } = parseSongText(raw);
  const arrangements = new Set(order).size === order.length && order.join() === sections.map((s) => s.id).join()
    ? [] : [{ id: 'a1', name: 'Original', order }];
  return { title: title.trim() || 'Sem título', authors: '', copyright: '', ccli: '', key: '', themes: [], notes: '', source: 'texto', sections, arrangements };
}

// ───────────── OpenLyrics ─────────────
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
  if (e.startsWith('#x') || e.startsWith('#X')) return String.fromCodePoint(parseInt(e.slice(2), 16));
  if (e.startsWith('#')) return String.fromCodePoint(parseInt(e.slice(1), 10));
  return ENTITIES[e.toLowerCase()] ?? m;
});
function unCdata(s: string): string {
  let out = '';
  let from = 0;
  for (;;) {
    const open = s.indexOf('<![CDATA[', from);
    const close = open < 0 ? -1 : s.indexOf(']]>', open + 9);
    if (close < 0) return out + s.slice(from);
    out += s.slice(from, open) + s.slice(open + 9, close).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    from = close + 3;
  }
}
const textOf = (s: string) => decode(stripTags(unCdata(s))).trim();
const all = (xml: string, tag: string): string[] => Array.from(elements(xml, tag), (e) => e.body);
const first = (xml: string, tag: string): string => textOf(all(xml, tag)[0] ?? '');

const OL_KIND: Record<string, SongSectionKind> = { v: 'verse', c: 'chorus', p: 'prechorus', b: 'bridge', i: 'intro', e: 'outro', o: 'other' };

/** Lê um ficheiro OpenLyrics 0.8/0.9 (OpenLP, EasyWorship e outros exportam este formato). Ignora acordes e marcas de formatação. */
export function parseOpenLyrics(xml: string): SongDraft {
  if (!/<song[\s>]/i.test(xml)) throw new SongImportError('bad_xml', 'Não é um ficheiro OpenLyrics.');
  const titles = all(xml, 'titles')[0] ?? '';
  const title = first(titles, 'title') || first(xml, 'title');
  const authors = all(all(xml, 'authors')[0] ?? '', 'author').map(textOf).filter(Boolean).join(', ');
  const themes = all(all(xml, 'themes')[0] ?? '', 'theme').map(textOf).filter(Boolean);
  const verseNames: string[] = [];
  const sections: SongSection[] = [];
  const idByName = new Map<string, string>();
  const counters: Record<string, number> = {};
  for (const m of elements(xml, 'verse')) {
    const name = /name\s*=\s*"([^"]*)"/i.exec(m.attrs)?.[1] ?? `v${sections.length + 1}`;
    const body = unCdata(m.body);
    const linesBlocks = all(body, 'lines');
    const raw = linesBlocks.length ? linesBlocks.join('\n') : body;
    const marked = raw.replace(/<chord\s[^<>]*>/gi, (tag) => { const c = /(?:name|root)="([^"]+)"/i.exec(tag)?.[1]; return c ? `[${c}]` : tag; }).replace(/<br\s*\/?>/gi, '\n');
    const text = decode(stripTags(marked)).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (!text) continue;
    const letter = (name[0] ?? 'o').toLowerCase();
    const kind = OL_KIND[letter] ?? 'other';
    const n = (counters[kind] = (counters[kind] ?? 0) + 1);
    const label = kind === 'verse' || kind === 'chorus' || kind === 'bridge' ? `${KIND_LABEL[kind]}${n > 1 || kind === 'verse' ? ` ${n}` : ''}` : KIND_LABEL[kind];
    const id = uniqueIds(sections.length + 1);
    sections.push({ id, kind, label, text });
    idByName.set(name, id);
    verseNames.push(name);
  }
  if (sections.length === 0) throw new SongImportError('no_lyrics', 'O ficheiro não tem letra.');
  const orderAttr = first(xml, 'verseOrder');
  const order = orderAttr ? orderAttr.split(/\s+/).map((n) => idByName.get(n)).filter((x): x is string => !!x) : [];
  const arrangements = order.length > 0 && order.join() !== sections.map((s) => s.id).join() ? [{ id: 'a1', name: 'Original', order }] : [];
  return {
    title: title || 'Sem título', authors, copyright: first(xml, 'copyright'), ccli: first(xml, 'ccliNo'), key: first(xml, 'key').slice(0, 12),
    themes: themes.slice(0, 20), notes: '', source: 'OpenLyrics', sections, arrangements,
  };
}

/** Ficheiro de importação: XML OpenLyrics ou texto simples. */
export function parseSongFile(name: string, content: string): SongDraft {
  const text = content.replace(/^\uFEFF/, '');
  if (!text.trim()) throw new SongImportError('empty', 'O ficheiro está vazio.');
  if (/^\s*<\?xml|^\s*<song[\s>]/i.test(text)) return parseOpenLyrics(text);
  return songFromText(text, name.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[_]+/g, ' '));
}

// ───────────── Slides ─────────────
export interface SongSlidesOptions { arrangementId?: string | null; maxLines?: number; themeId?: string | null; backgroundMediaId?: string | null; backgroundKind?: 'image' | 'video' | null }

/** Ordem de execução: o arranjo pedido, senão a ordem das secções. */
export function songOrder(song: Pick<SongData, 'sections' | 'arrangements'>, arrangementId?: string | null): string[] {
  const a = arrangementId ? song.arrangements.find((x) => x.id === arrangementId) : undefined;
  return a ? a.order : song.sections.map((s) => s.id);
}

/** Gera os slides do louvor: uma secção pode ocupar vários slides se tiver mais linhas do que `maxLines` (nunca se corta uma linha). */
export function songToSlides(song: Pick<SongData, 'title' | 'sections' | 'arrangements'>, o: SongSlidesOptions = {}): SlideContentInput[] {
  const maxLines = Math.max(1, Math.min(12, o.maxLines ?? 4));
  const out: SlideContentInput[] = [];
  const byId = new Map(song.sections.map((s) => [s.id, s]));
  for (const id of songOrder(song, o.arrangementId)) {
    const sec = byId.get(id);
    if (!sec) continue;
    const blocks = stripChords(sec.text).split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
    const pieces = blocks.flatMap((b) => {
      const ls = b.split('\n');
      const parts: string[] = [];
      for (let i = 0; i < ls.length; i += maxLines) parts.push(ls.slice(i, i + maxLines).join('\n'));
      return parts;
    });
    pieces.forEach((text, i) => out.push({
      kind: 'song', title: pieces.length > 1 ? `${sec.label} (${i + 1}/${pieces.length})` : sec.label, text, reference: null, groupLabel: song.title,
      backgroundMediaId: o.backgroundMediaId ?? null, backgroundKind: o.backgroundKind ?? null, themeId: o.themeId ?? null,
    }));
  }
  return out;
}

// ───────────── Duplicados ─────────────
export const songTitleKey = (title: string) => norm(title);
export const songLyricsKey = (sections: ReadonlyArray<Pick<SongSection, 'text'>>) => norm(sections.map((s) => stripChords(s.text)).join(' '));
const wordSet = (s: string) => new Set(s.split(' ').filter((w) => w.length > 2));
const jaccard = (a: Set<string>, b: Set<string>) => {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter += 1;
  return inter / (a.size + b.size - inter);
};

export interface SongLike { id: string; title: string; sections: ReadonlyArray<Pick<SongSection, 'text'>> }
/** Músicas parecidas com `cand`: mesmo título, ou letra idêntica, ou letra com ≥85% das palavras em comum (arranjos e repetições diferentes). */
export function findSimilarSongs(cand: { title: string; sections: ReadonlyArray<Pick<SongSection, 'text'>> }, others: ReadonlyArray<SongLike>, excludeId?: string): string[] {
  const t = songTitleKey(cand.title);
  const lyr = songLyricsKey(cand.sections);
  const words = wordSet(lyr);
  const out: string[] = [];
  for (const o of others) {
    if (o.id === excludeId) continue;
    const sameTitle = t.length > 0 && songTitleKey(o.title) === t;
    const olyr = songLyricsKey(o.sections);
    const sameLyrics = lyr.length >= 20 && olyr === lyr;
    const similar = words.size >= 8 && jaccard(words, wordSet(olyr)) >= 0.85;
    if (sameTitle || sameLyrics || similar) out.push(o.id);
  }
  return out;
}

/** Grupos de músicas repetidas na biblioteca (mesmo título ou mesma letra). Cada grupo tem 2 ou mais ids. */
export function findDuplicateGroups(songs: ReadonlyArray<SongLike>): string[][] {
  const parent = new Map<string, string>(songs.map((s) => [s.id, s.id]));
  const find = (x: string): string => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(x, r); return r; };
  const union = (a: string, b: string) => { const ra = find(a); const rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  const seen = new Map<string, string>();
  for (const s of songs) {
    const keys = [`t:${songTitleKey(s.title)}`];
    const lyr = songLyricsKey(s.sections);
    if (lyr.length >= 20) keys.push(`l:${lyr}`);
    for (const k of keys) { if (k === 't:') continue; const prev = seen.get(k); if (prev) union(prev, s.id); else seen.set(k, s.id); }
  }
  const groups = new Map<string, string[]>();
  for (const s of songs) { const r = find(s.id); groups.set(r, [...(groups.get(r) ?? []), s.id]); }
  return [...groups.values()].filter((g) => g.length > 1);
}
