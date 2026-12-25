/**
 * Importação da programação do culto: transforma as linhas de um documento (PDF, Word, texto) num rascunho de
 * momentos e itens. São regras fixas, sem rede nem modelos: o resultado é sempre revisto pelo operador antes de
 * se criar o culto, e o que não se reconhece é devolvido em `ignored` em vez de desaparecer.
 */
import type { MomentKind } from '@beamly/protocol';
import { formatReference, parseReference, type BibleLocale } from './bible';
import { detectReferences } from './sense';

export type ProgramItemKind = 'song' | 'verse' | 'topic' | 'notice';
export interface ProgramItem { kind: ProgramItemKind; text: string }
export interface ProgramMoment { kind: MomentKind; title: string; responsible: string; plannedSeconds: number; notes: string; items: ProgramItem[] }
export interface ProgramDraft { title: string; moments: ProgramMoment[]; ignored: string[] }

export const PROGRAM_LIMITS = { lines: 1500, moments: 60, items: 100 } as const;

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const KEYWORDS: ReadonlyArray<[MomentKind, RegExp]> = [
  ['welcome', /^(boas[ -]?vindas|acolhimento|abertura|welcome|opening|bienvenida)\b/],
  ['prayer', /^(oracao|oracoes|intercessao|prayer|oracion)\b/],
  ['worship', /^((momento|periodo|tempo) de (louvor|adoracao)|louvor(es)?|adoracao|canticos|worship|praise|alabanza)\b/],
  ['announcements', /^(avisos|anuncios|comunicados|informacoes|announcements|notices)\b/],
  ['offering', /^(dizimos e ofertas|ofertas?|ofertorio|dizimos|offering|ofrendas?)\b/],
  ['sermon', /^(ministracao da palavra|pregacao|mensagem|sermao|palavra|sermon|message|predicacion|predica)\b/],
  ['closing', /^(encerramento|bencao( apostolica| final)?|posludio|despedida|closing|cierre)\b/],
  ['custom', /^(santa ceia|ceia|batismos?|testemunhos?|apresentacao de criancas|escola biblica|ebd|communion|baptism)\b/],
];
/** Momentos cujas linhas são uma lista (louvores, avisos): só um cabeçalho inequívoco os termina. */
const LIST_KINDS: ReadonlySet<MomentKind> = new Set(['worship', 'announcements']);

const RESPONSIBLE_LABEL = /^(responsavel|dirigente|pregador[a]?|preletor[a]?|ministro|lider|orador[a]?|com)$/;
const HONORIFIC = /^(pr|pra|pastor|pastora|rev|reverendo|irmao|irma|ir|diac|diacono|diaconisa|presb|presbitero|min|ev|evangelista|miss|missionari[oa]|bispo|apostolo|equipa|equipe|ministerio|banda|grupo|coral)\b\.?/;
const VERSE_LABEL = /^(leitura( biblica)?|texto( base| biblico)?|versiculo|passagem|reading|lectura)\s*[:\-–—]\s*/;
const TOPIC_LABEL = /^(tema|titulo|topic)\s*[:\-–—]\s*/;
const MUSICAL_KEY = /^(tom\s*:?\s*)?[A-G](#|b)?m?$/i;
const NAME_WORD = /^\p{Lu}[\p{L}'’.-]*$/u;
const ARTICLE = /^(a|o|as|os|um|uma|the|el|la)$/i;
const CONNECTOR = /^(de|da|do|das|dos|e|y)$/i;

/** "Ana Silva", "João de Deus": 1 a 3 nomes com maiúscula, sem artigo à cabeça. */
const looksLikeName = (s: string) => {
  const words = s.split(' ');
  const names = words.filter((w) => !CONNECTOR.test(w));
  return names.length >= 1 && names.length <= 3 && !ARTICLE.test(words[0]!) && names.every((w) => NAME_WORD.test(w));
};

/** Aplica a expressão ao texto sem acentos e devolve o resto do ORIGINAL depois do prefixo reconhecido. */
const stripLabel = (s: string, label: RegExp): string | null => {
  const m = label.exec(plain(s));
  return m ? s.slice(m[0].length).trim() : null;
};

/** Referência bíblica da linha, já no formato normalizado, ou null. */
function asReference(text: string, locale: BibleLocale): string | null {
  const direct = parseReference(text);
  if (direct.ok) return formatReference(direct.ref, locale);
  const [hit, more] = detectReferences(text);
  // só conta se a linha for essencialmente a referência (um louvor que cite um livro continua a ser louvor)
  return hit && !more && hit.heard.length >= text.length * 0.6 ? formatReference(hit.ref, locale) : null;
}

const clock = (h: string, m: string | undefined) => (Number(h) < 24 && Number(m ?? 0) < 60 ? Number(h) * 60 + Number(m ?? 0) : null);
const TIME = /^(\d{1,2})(?:\s*[:h]\s*(\d{2})\s*h?|\s*h(?![\p{L}\d]))/iu;
const DURATION = /\(?\s*\b(\d{1,3})\s*(?:min(?:utos?|s)?\b\.?|['’](?![\p{L}\d]))\s*\)?/iu;

interface Line { text: string; listed: boolean; startsAt: number | null; duration: number | null }

function readLine(raw: string): Line | null {
  // uma linha de programa é curta; o limite impede que uma linha preparada prenda as expressões abaixo
  let text = raw.slice(0, 1000).replace(/\s+/g, ' ').trim().replace(/^\| ?| ?\|$/g, '');
  if (!/[\p{L}\d]/u.test(text)) return null;
  if (/^(p[aá]g(ina|\.)?|page)?\s*\d+(\s*(de|of|\/)\s*\d+)?$/i.test(text)) return null;
  let listed = false;
  const bullet = /^(?:[•●▪◦‣·*♪♫–—-]|\d{1,2}[.)]|[a-z]\))\s*(?=\D|\d)/u.exec(text);
  if (bullet && text.length > bullet[0].length) { listed = true; text = text.slice(bullet[0].length).trim(); }
  let startsAt: number | null = null;
  let duration: number | null = null;
  const t = TIME.exec(text);
  if (t) {
    startsAt = clock(t[1]!, t[2]);
    if (startsAt !== null) {
      text = text.slice(t[0].length).replace(/^\s*[|:–—-]?\s*/, '');
      const end = TIME.exec(text); // "19:00 - 19:10"
      const endAt = end ? clock(end[1]!, end[2]) : null;
      if (end && endAt !== null) {
        if (endAt > startsAt) duration = (endAt - startsAt) * 60;
        text = text.slice(end[0].length).replace(/^\s*[|:–—-]?\s*/, '');
      }
    }
  }
  const d = DURATION.exec(text);
  if (d) {
    duration = Number(d[1]) * 60;
    text = `${text.slice(0, d.index)} ${text.slice(d.index + d[0].length)}`.replace(/\s+/g, ' ').replace(/(?<![ |–—-])[ |–—-]*[|–—-] ?$/, '').replace(/\|\s*\|/g, '|').trim();
  }
  return { text, listed, startsAt, duration };
}

/** Separa "Louvor – Ana | 2" em partes; "João 3:16" e "3-5" ficam inteiros. */
const segments = (s: string) => s.split(/\s*\|\s*|\s+[–—-]\s+|:\s+(?!\d)|:$/).map((x) => x.trim()).filter(Boolean);

export function parseProgram(input: string | readonly string[], locale: BibleLocale = 'pt-PT'): ProgramDraft {
  const rows = (typeof input === 'string' ? input.split(/\r?\n/) : input).slice(0, PROGRAM_LIMITS.lines);
  const draft: ProgramDraft = { title: '', moments: [], ignored: [] };
  const starts: Array<number | null> = [];
  let current: ProgramMoment | null = null;

  const addItem = (m: ProgramMoment, kind: ProgramItemKind, text: string) => {
    if (m.items.length < PROGRAM_LIMITS.items) m.items.push({ kind, text: text.slice(0, 500) });
  };
  const addNote = (m: ProgramMoment, text: string) => { m.notes = `${m.notes}${m.notes ? '\n' : ''}${text}`.slice(0, 5000); };

  /** Uma linha (ou parte dela) que pertence a um momento: decide o que é. */
  const place = (m: ProgramMoment, text: string) => {
    const verse = stripLabel(text, VERSE_LABEL);
    if (verse !== null) { if (verse) addItem(m, 'verse', asReference(verse, locale) ?? verse); return; }
    const topic = stripLabel(text, TOPIC_LABEL);
    if (topic !== null) { if (topic) addItem(m, 'topic', topic); return; }
    const ref = asReference(text, locale);
    if (ref) { addItem(m, 'verse', ref); return; }
    if (m.kind === 'worship') { for (const t of text.split(/\s*;\s*/).filter(Boolean)) if (!MUSICAL_KEY.test(t)) addItem(m, 'song', t); }
    else if (m.kind === 'announcements') addItem(m, 'notice', text);
    else if (m.kind === 'sermon') addItem(m, 'topic', text);
    else addNote(m, text);
  };

  /** As partes que seguem o nome do momento na própria linha do cabeçalho. */
  const headerParts = (m: ProgramMoment, parts: string[]) => {
    let labelled = false;
    for (const part of parts) {
      const key = plain(part);
      if (RESPONSIBLE_LABEL.test(key)) { labelled = true; continue; }
      const explicit = /^(com|by) /.exec(key);
      if (labelled || explicit) { m.responsible = part.slice(explicit?.[0].length ?? 0).slice(0, 120); labelled = false; }
      else if (HONORIFIC.test(key)) m.responsible = part.slice(0, 120);
      else if (m.kind !== 'worship' && m.kind !== 'sermon' && !asReference(part, locale) && looksLikeName(part)) m.responsible = part.slice(0, 120);
      else place(m, part);
    }
  };

  for (const raw of rows) {
    const line = readLine(raw);
    if (!line || !line.text) continue;
    const parts = segments(line.text);
    const head = parts[0] ?? line.text;
    const key = plain(head);
    let kind: MomentKind | null = null;
    let rest = '';
    for (const [k, re] of KEYWORDS) {
      const m = re.exec(key);
      if (m) { kind = k; rest = key.slice(m[0].length).trim(); break; }
    }
    const strict = rest === '' || rest.startsWith('(') || parts.length > 1 || line.startsAt !== null || line.duration !== null;
    const loose = !line.listed && !(current && LIST_KINDS.has(current.kind)) && rest.split(' ').length <= 4 && line.text.length <= 60 && !/[.!?]$/.test(line.text);
    const isHeader = kind ? strict || loose : line.startsAt !== null;

    if (isHeader) {
      if (draft.moments.length >= PROGRAM_LIMITS.moments) { draft.ignored.push(raw.trim()); continue; }
      current = { kind: kind ?? 'custom', title: head.slice(0, 120), responsible: '', plannedSeconds: line.duration ?? 0, notes: '', items: [] };
      draft.moments.push(current);
      starts.push(line.startsAt);
      headerParts(current, parts.slice(1));
      continue;
    }
    if (!current) {
      if (!draft.title) draft.title = line.text.replace(/\s*\|\s*/g, ' · ').slice(0, 200);
      else draft.ignored.push(line.text);
      continue;
    }
    if (parts.length === 2 && RESPONSIBLE_LABEL.test(plain(parts[0]!))) { current.responsible = parts[1]!.slice(0, 120); continue; }
    place(current, line.text.replace(/\s*\|\s*/g, ' - '));
  }

  // Sem duração escrita, a diferença entre horas seguidas dá a duração prevista (até 3 h).
  draft.moments.forEach((m, i) => {
    const a = starts[i], b = starts[i + 1];
    if (!m.plannedSeconds && a != null && b != null && b > a && b - a <= 180) m.plannedSeconds = (b - a) * 60;
  });
  return draft;
}
