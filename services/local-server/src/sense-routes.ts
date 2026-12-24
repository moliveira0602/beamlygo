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
        preview: text.length > 160 ? `${text.slice(0, 157)}…` : text,
      };
    });
    return { hits };
  });
}
