/**
 * Cifras (acordes sobre a letra) para os músicos. Aceita os dois formatos habituais:
 *  - cifra em duas linhas (acordes por cima da letra, alinhados com espaços);
 *  - ChordPro, com o acorde dentro da letra: "[G]Grande é o [D]Senhor".
 * O público nunca vê acordes: `stripChords` devolve só a letra.
 */
const CHORD = /^[A-G][#b♯♭]?(?:maj|min|dim|aug|sus|add|m|M|°|º|\+|-|\d|[#b]|\([^)\s]{1,8}\))*(?:\/(?:[A-G][#b♯♭]?|\d{1,2}))?$/;
export const isChord = (s: string) => CHORD.test(s);

/** Sinais que podem acompanhar acordes numa linha só de acordes (compassos, repetições). */
const FILLER = /^(\||\|\||:|-|–|x\d{1,2}|\d{1,2}x|\(|\))$/i;
const isChordLine = (line: string) => {
  const tokens = line.trim().split(/\s+/).filter(Boolean);
  return tokens.some(isChord) && tokens.every((t) => isChord(t) || FILLER.test(t));
};
const INLINE = /\[([^\][\n]{1,16})\]/g;
const hasInline = (line: string) => [...line.matchAll(INLINE)].some((m) => isChord(m[1]!));

/** Junta a linha de acordes à linha de letra por baixo, cada acorde na coluna onde estava. */
function merge(chords: string, lyric: string): string {
  const found = [...chords.matchAll(/\S+/g)].filter((m) => isChord(m[0]));
  let out = '';
  let at = 0;
  const lead = lyric.length - lyric.trimStart().length;
  const text = lyric.padEnd(Math.max(lyric.length, ...found.map((m) => m.index)));
  for (const m of found) {
    const col = Math.max(at, m.index);
    out += `${text.slice(at, col)}[${m[0]}]`;
    at = col;
  }
  return (out + text.slice(at)).slice(out.startsWith('[') ? 0 : lead).trimEnd();
}

/** Converte a cifra em duas linhas para ChordPro; o que já está em ChordPro fica igual. */
export function toChordPro(raw: string): string {
  const lines = raw.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!isChordLine(line)) { out.push(line); continue; }
    const next = lines[i + 1];
    if (next !== undefined && next.trim() && !isChordLine(next) && !hasInline(next) && !/^\s*[[(].*[\])]\s*$/.test(next)) { out.push(merge(line, next)); i++; }
    else out.push(line.trim().split(/\s+/).map((t) => (isChord(t) ? `[${t}]` : t)).join(' ')); // introdução, solo…
  }
  return out.join('\n');
}

/** Só a letra: tira os acordes e as linhas que eram apenas acordes. */
export function stripChords(raw: string): string {
  return toChordPro(raw)
    .split('\n')
    .flatMap((line) => {
      if (!hasInline(line)) return [line];
      const text = line.replace(INLINE, (all, c: string) => (isChord(c) ? '' : all)).replace(/ {2,}/g, ' ').trim();
      return text.split(/\s+/).every((t) => !t || FILLER.test(t)) ? [] : [text];
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface ChordSegment { chord: string | null; text: string }
/** Parte cada linha ChordPro em pedaços "acorde + letra que começa nele", para desenhar o acorde por cima. */
export function chordLines(raw: string): ChordSegment[][] {
  return toChordPro(raw).split('\n').map((line) => {
    const out: ChordSegment[] = [];
    let last = 0;
    let chord: string | null = null;
    for (const m of line.matchAll(INLINE)) {
      if (!isChord(m[1]!)) continue;
      const text = line.slice(last, m.index);
      if (text || chord) out.push({ chord, text });
      chord = m[1]!;
      last = m.index + m[0].length;
    }
    const rest = line.slice(last);
    if (rest || chord) out.push({ chord, text: rest });
    return out;
  });
}

const lineKey = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Procura, nas secções de um louvor, as linhas que estão num slide e devolve-as com os acordes
 * (incluindo linhas só de acordes antes delas, como uma introdução). `null` se não houver cifra.
 */
export function findChords(slideText: string, sections: ReadonlyArray<{ text: string }>): string | null {
  const wanted = slideText.split('\n').map(lineKey).filter(Boolean);
  if (!wanted.length) return null;
  for (const sec of sections) {
    const lines = toChordPro(sec.text).split('\n');
    const lyric = lines.map((l, i) => ({ i, key: lineKey(stripChords(l)) })).filter((l) => l.key);
    for (let s = 0; s + wanted.length <= lyric.length; s++) {
      if (!wanted.every((w, k) => lyric[s + k]!.key === w)) continue;
      const from = s === 0 ? 0 : lyric[s - 1]!.i + 1;
      const chunk = lines.slice(from, lyric[s + wanted.length - 1]!.i + 1).join('\n').trim();
      if (hasInline(chunk) || chunk.split('\n').some(hasInline)) return chunk;
    }
  }
  return null;
}

/** Páginas do esboço da pregação: separadas por uma linha "---"; sem nenhuma, por linhas em branco. */
export function outlinePages(text: string): string[] {
  const raw = text.replace(/\r\n?/g, '\n');
  const sep = /^\s*-{3,}\s*$/m.test(raw) ? /^\s*-{3,}\s*$/m : /\n\s*\n/;
  return raw.split(sep).map((p) => p.trim()).filter(Boolean);
}
