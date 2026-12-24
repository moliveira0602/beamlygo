import type { FastifyInstance, RouteShorthandOptions } from 'fastify';
import { z } from 'zod';
import { detectReferences, formatReference, plainVerseText, type SenseConfidence, type SenseReason } from '@beamly/core';
import type { BeamlyDb } from '@beamly/database';
import { bibleLocale } from './bible-routes';

export interface SenseRouteCtx {
  app: FastifyInstance;
  db: BeamlyDb;
  /** só o operador: o telemóvel e o palco nunca analisam texto nem projetam */
  operatorOnly: RouteShorthandOptions;
}

/** Uma proposta do Sense, já confirmada (ou não) na tradução instalada. */
export interface SenseHitDto {
  label: string;
  book: number;
  /** o trecho dito que originou a proposta */
  heard: string;
  confidence: SenseConfidence;
  reasons: SenseReason[];
  /** a passagem existe na tradução escolhida; se não, nunca fica acima de "baixa" e a interface não a deixa projetar */
  found: boolean;
  verses: number;
  preview: string;
}

const MAX_HITS = 12;
const MAX_MATCHES = 6;

/** Um versículo encontrado pelas palavras ditas (quando não há referência no texto). */
export interface SenseMatchDto { label: string; preview: string }

const short = (s: string) => (s.length > 160 ? `${s.slice(0, 157)}…` : s);
const words = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/**
 * Procura as palavras da última linha em TODAS as traduções instaladas (cada uma diz a frase à sua maneira) e mostra o
 * texto da escolhida. Primeiro quem tem a frase seguida, depois quem aparece em mais traduções.
 */
function matchWords(db: BeamlyDb, primary: string, text: string, loc: Parameters<typeof formatReference>[1]): SenseMatchDto[] {
  const said = words(text.trim().split('\n').pop() ?? '').slice(-8);
  if (said.length < 2 && (said[0]?.length ?? 0) < 4) return [];
  const search = (terms: string[]) => {
    const found = new Map<string, { book: number; chapter: number; verse: number; phrase: boolean; n: number; rank: number }>();
    for (const b of db.listBibles()) {
      db.bibleSearch(b.id, terms.join(' '), 40).forEach((v, rank) => {
        const key = `${v.book}:${v.chapter}:${v.verse}`;
        const phrase = ` ${words(plainVerseText(v.text)).join(' ')}`.includes(` ${said.join(' ')}`);
        const hit = found.get(key);
        if (hit) { hit.n += 1; hit.phrase ||= phrase; hit.rank = Math.min(hit.rank, rank); }
        else found.set(key, { book: v.book, chapter: v.chapter, verse: v.verse, phrase, n: 1, rank });
      });
    }
    return [...found.values()];
  };
  let all = search(said);
  // nada com todas as palavras: tenta só com as mais longas ("o", "de" variam entre traduções)
  const long = said.filter((w) => w.length >= 3);
  if (!all.length && long.length >= 2 && long.length < said.length) all = search(long);
  const out: SenseMatchDto[] = [];
  for (const m of all.sort((a, b) => Number(b.phrase) - Number(a.phrase) || b.n - a.n || a.rank - b.rank)) {
    const ranges = [{ from: { c: m.chapter, v: m.verse }, to: { c: m.chapter, v: m.verse } }];
    const verse = db.bibleVerses(primary, m.book, ranges)[0];
    if (!verse) continue;
    out.push({ label: formatReference({ book: m.book, ranges }, loc), preview: short(plainVerseText(verse.text)) });
    if (out.length === MAX_MATCHES) break;
  }
  return out;
}

/**
 * Beamly Sense: analisa TEXTO (uma transcrição) à procura de passagens. Não recebe áudio, não guarda nada
 * (a transcrição vive só neste pedido) e nunca projeta: devolve propostas para o operador decidir.
 */
export function registerSenseRoutes(c: SenseRouteCtx) {
  const { app, db } = c;
  app.post('/api/sense/detect', c.operatorOnly as object, async (req, reply) => {
    const b = z.object({ text: z.string().max(20_000), translations: z.array(z.string().max(80)).min(1).max(2), locale: z.string().max(8).optional() }).safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'bad_request' });
    const primary = b.data.translations[0]!;
    if (!db.getBible(primary)) return reply.code(404).send({ error: 'unknown_translation', id: primary });
    const loc = bibleLocale(db, b.data.locale);
    const hits: SenseHitDto[] = detectReferences(b.data.text).slice(0, MAX_HITS).map((cand) => {
      const verses = db.bibleVerses(primary, cand.ref.book, cand.ref.ranges);
      const found = verses.length > 0;
      const first = verses[0];
      const text = first ? plainVerseText(first.text) : '';
      return {
        label: formatReference(cand.ref, loc), book: cand.ref.book, heard: cand.heard,
        // Nunca inventar: o que a tradução não tem fica "baixa" e marcado como não encontrado.
        confidence: found ? cand.confidence : 'low', reasons: cand.reasons, found, verses: verses.length,
        preview: short(text),
      };
    });
    // Sem referência reconhecida, o que foi dito pode ser o próprio versículo ("Deus amou o mundo").
    return { hits, matches: hits.some((h) => h.found) ? [] : matchWords(db, primary, b.data.text, loc) };
  });
}
