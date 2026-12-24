import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest, RouteShorthandOptions } from 'fastify';
import { z } from 'zod';
import {
  BIBLE_LICENSES, BibleImportError, bibleId, chunkVerses, formatReference, MAX_BIBLE_BYTES, parseBibleFile, parseReference,
  type BibleLocale, type ParsedBible,
} from '@beamly/core';
import type { BeamlyDb } from '@beamly/database';
import type { BibleVerseDto, Slide, SlideContentInput } from '@beamly/protocol';
import type { LiveService } from './live-service';

type Guard = RouteShorthandOptions;
export interface BibleRouteCtx {
  app: FastifyInstance;
  db: BeamlyDb;
  live: LiveService;
  /** operador (as rotas da Bíblia nunca estão disponíveis ao telemóvel/palco) */
  operatorOnly: Guard;
  /** operador + Safe Mode (instalar é pesado: bloqueia o servidor alguns instantes; apagar é destrutivo) */
  heavy: Guard;
  destructive: Guard;
}

const MAX_VERSES_PER_REQUEST = 200;
const PENDING_TTL_MS = 10 * 60 * 1000;
const LOCALES: BibleLocale[] = ['pt-PT', 'pt-BR', 'en', 'es'];

/** Idioma dos nomes dos livros: o pedido do Studio, ou o guardado nas definições, ou pt-PT. */
export function bibleLocale(db: BeamlyDb, override?: string): BibleLocale {
  if (override && (LOCALES as string[]).includes(override)) return override as BibleLocale;
  const l = db.getSetting<string>('locale', 'pt-PT');
  return (LOCALES as string[]).includes(l) ? (l as BibleLocale) : 'pt-PT';
}

/** Resolve a referência e os versículos de cada tradução pedida; devolve o erro HTTP quando não dá. */
export function resolveBible(db: BeamlyDb, refText: string, ids: string[]):
  | { ok: true; ref: Extract<ReturnType<typeof parseReference>, { ok: true }>['ref']; per: Array<{ id: string; abbreviation: string; verses: BibleVerseDto[] }> }
  | { ok: false; status: number; body: Record<string, unknown> } {
  const p = parseReference(refText);
  if (!p.ok) return { ok: false, status: 400, body: { error: 'bad_reference', reason: p.reason, ...(p.book ? { book: p.book } : {}) } };
  const per: Array<{ id: string; abbreviation: string; verses: BibleVerseDto[] }> = [];
  for (const id of ids) {
    const t = db.getBible(id);
    if (!t) return { ok: false, status: 404, body: { error: 'unknown_translation', id } };
    per.push({ id, abbreviation: t.abbreviation, verses: db.bibleVerses(id, p.ref.book, p.ref.ranges) });
  }
  if (per.some((x) => x.verses.length > MAX_VERSES_PER_REQUEST)) return { ok: false, status: 400, body: { error: 'too_many_verses', max: MAX_VERSES_PER_REQUEST } };
  return { ok: true, ref: p.ref, per };
}

type Resolved = Extract<ReturnType<typeof resolveBible>, { ok: true }>;
interface BuiltChunk { content: SlideContentInput; first: { c: number; v: number }; last: { c: number; v: number } }

/** Blocos de versículos prontos a projetar (uma ou duas traduções): usado pelos slides do culto e pela projeção rápida. */
export function buildVerseContents(r: Resolved, loc: BibleLocale, maxChars: number): BuiltChunk[] | null {
  const primary = r.per[0]!;
  if (primary.verses.length === 0) return null;
  const second = r.per[1];
  const secondBy = new Map((second?.verses ?? []).map((v) => [`${v.chapter}:${v.verse}`, v.text]));
  const abbr = r.per.map((x) => x.abbreviation).join(' · ');
  return chunkVerses(primary.verses, loc, maxChars).map((ch) => {
    const text = second
      ? `${ch.text}\n\n${ch.verses.map((v) => secondBy.get(`${v.chapter}:${v.verse}`)).filter(Boolean).join(' ')}`.trim()
      : ch.text;
    const f = ch.verses[0]!, l = ch.verses[ch.verses.length - 1]!;
    return {
      content: { kind: 'verse', title: ch.label, text, reference: `${ch.label} · ${abbr}`, groupLabel: null, backgroundMediaId: null, backgroundKind: null },
      first: { c: f.chapter, v: f.verse }, last: { c: l.chapter, v: l.verse },
    };
  });
}

export function registerBibleRoutes(c: BibleRouteCtx) {
  const { app, db, live } = c;
  const idsParam = z.string().max(300).transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 4));
  // Uma análise pendente de cada vez, em memória (nada é guardado antes de o utilizador declarar a licença).
  let pending: { token: string; parsed: ParsedBible; expires: number } | null = null;

  app.get('/api/bible/translations', c.operatorOnly as object, async () => db.listBibles());

  app.post('/api/bible/inspect', { ...(c.heavy as object), bodyLimit: MAX_BIBLE_BYTES + 1024 * 1024 }, async (req, reply) => {
    const b = z.object({ content: z.string().max(MAX_BIBLE_BYTES) }).safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'bad_request' });
    try {
      const parsed = parseBibleFile(b.data.content);
      const token = randomUUID();
      pending = { token, parsed, expires: Date.now() + PENDING_TTL_MS };
      const books = [...new Set(parsed.verses.map((v) => v.book))].sort((x, y) => x - y);
      return { token, format: parsed.format, meta: parsed.meta, verseCount: parsed.verses.length, books, suggestedId: bibleId(parsed.meta.abbreviation, parsed.meta.language) };
    } catch (e) {
      if (e instanceof BibleImportError) return reply.code(400).send({ error: 'import_failed', code: e.code, detail: e.message });
      throw e;
    }
  });

  app.post('/api/bible/import', c.heavy as object, async (req, reply) => {
    const b = z.object({
      token: z.string().uuid(),
      name: z.string().trim().min(1).max(120), abbreviation: z.string().trim().min(1).max(16), language: z.string().trim().min(2).max(12),
      license: z.enum(BIBLE_LICENSES), licenseNote: z.string().trim().max(300).default(''), source: z.string().trim().max(300).default(''),
      /** O utilizador confirma que tem direito de usar este texto. Sem isto nada é instalado. */
      declared: z.literal(true),
      replace: z.boolean().default(false),
    }).safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: b.error.issues.some((i) => i.path[0] === 'declared') ? 'declaration_required' : 'bad_request' });
    if (!pending || pending.token !== b.data.token || pending.expires < Date.now()) return reply.code(410).send({ error: 'expired_or_unknown_token' });
    const id = bibleId(b.data.abbreviation, b.data.language);
    try {
      const t = db.installBible(
        { id, name: b.data.name, abbreviation: b.data.abbreviation, language: b.data.language, license: b.data.license, licenseNote: b.data.licenseNote, source: b.data.source },
        pending.parsed.verses, b.data.replace,
      );
      pending = null;
      live.broadcastChanged('bible');
      return t;
    } catch (e) {
      if ((e as Error).message === 'bible_exists') return reply.code(409).send({ error: 'exists', id });
      throw e;
    }
  });

  app.delete('/api/bible/translations/:id', c.destructive as object, async (req, reply) => {
    const { id } = z.object({ id: z.string().max(80) }).parse(req.params);
    if (!db.deleteBible(id)) return reply.code(404).send({ error: 'not_found' });
    live.broadcastChanged('bible');
    return reply.code(204).send();
  });

  app.get('/api/bible/lookup', c.operatorOnly as object, async (req, reply) => {
    const q = z.object({ ref: z.string().max(200), t: idsParam, loc: z.string().max(8).optional() }).safeParse(req.query);
    if (!q.success || q.data.t.length === 0) return reply.code(400).send({ error: 'bad_request' });
    const r = resolveBible(db, q.data.ref, q.data.t);
    if (!r.ok) return reply.code(r.status).send(r.body);
    return { label: formatReference(r.ref, bibleLocale(db, q.data.loc)), book: r.ref.book, translations: r.per };
  });

  app.get('/api/bible/search', c.operatorOnly as object, async (req, reply) => {
    const q = z.object({ q: z.string().max(200), t: z.string().max(80), limit: z.coerce.number().int().min(1).max(100).default(50), loc: z.string().max(8).optional() }).safeParse(req.query);
    if (!q.success) return reply.code(400).send({ error: 'bad_request' });
    if (!db.getBible(q.data.t)) return reply.code(404).send({ error: 'unknown_translation' });
    const loc = bibleLocale(db, q.data.loc);
    return db.bibleSearch(q.data.t, q.data.q, q.data.limit).map((v) => ({ ...v, label: formatReference({ book: v.book, ranges: [{ from: { c: v.chapter, v: v.verse }, to: { c: v.chapter, v: v.verse } }] }, loc) }));
  });

  /** Cria slides de versículos no culto (uma ou duas traduções). Permitido em Safe Mode: é só acrescentar. */
  app.post('/api/bible/to-slides', c.operatorOnly as object, async (req: FastifyRequest, reply: FastifyReply) => {
    const b = z.object({
      serviceId: z.string().max(80), ref: z.string().max(200), translations: z.array(z.string().max(80)).min(1).max(2),
      momentId: z.string().max(80).nullable().default(null), maxChars: z.number().int().min(80).max(1200).default(280), locale: z.string().max(8).optional(),
    }).safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'bad_request' });
    if (!db.getService(b.data.serviceId)) return reply.code(404).send({ error: 'not_found' });
    if (b.data.momentId && !db.getMoment(b.data.momentId)) return reply.code(400).send({ error: 'unknown_moment' });
    const r = resolveBible(db, b.data.ref, b.data.translations);
    if (!r.ok) return reply.code(r.status).send(r.body);
    const built = buildVerseContents(r, bibleLocale(db, b.data.locale), b.data.maxChars);
    if (!built) return reply.code(404).send({ error: 'no_verses' });
    const loc = bibleLocale(db, b.data.locale);
    const contents = built.map((x) => x.content);
    const created: Slide[] = db.addSlides(b.data.serviceId, contents, [], b.data.momentId);
    live.broadcastChanged('slides', b.data.serviceId);
    // Se este é o culto carregado, o primeiro slide fica em Preview (nunca vai para o ar sem confirmação).
    let previewed = false;
    if (live.current.serviceId === b.data.serviceId && created[0]) previewed = live.execute('operator', { type: 'preview.select', slideId: created[0].id }).ok;
    return { slides: created, previewed, label: formatReference(r.ref, loc) };
  });

  /**
   * Projeção rápida ("extra culto"): mostra uma passagem por cima do culto, sem a pôr no programa.
   * `dryRun` só devolve o que seria mostrado (pré-visualização). `chunk` escolhe o bloco de uma passagem longa.
   */
  app.post('/api/bible/show', c.operatorOnly as object, async (req: FastifyRequest, reply: FastifyReply) => {
    const b = z.object({
      ref: z.string().max(200).optional(), translations: z.array(z.string().max(80)).min(1).max(2), chunk: z.number().int().min(0).max(500).default(0),
      /** andar a partir do que está no ar: versículo seguinte/anterior (muda de capítulo se for preciso) */
      step: z.object({ book: z.number().int().min(1).max(66), c: z.number().int().min(1).max(200), v: z.number().int().min(1).max(200), dir: z.enum(['next', 'prev']) }).optional(),
      maxChars: z.number().int().min(80).max(1200).default(280), locale: z.string().max(8).optional(), dryRun: z.boolean().default(false),
    }).safeParse(req.body);
    if (!b.success || (!b.data.ref && !b.data.step)) return reply.code(400).send({ error: 'bad_request' });
    const loc = bibleLocale(db, b.data.locale);
    const refText = (book: number, from: { c: number; v: number }, to = from) => formatReference({ book, ranges: [{ from, to }] }, loc);
    let ref = b.data.ref ?? '';
    if (b.data.step) {
      const { book, c, v, dir } = b.data.step;
      const has = (rt: string) => { const x = resolveBible(db, rt, b.data.translations); return x.ok && (x.per[0]?.verses.length ?? 0) > 0 ? x : null; };
      let found: string | null = null;
      if (dir === 'next') {
        for (const cand of [{ c, v: v + 1 }, { c: c + 1, v: 1 }]) { const rt = refText(book, cand); if (has(rt)) { found = rt; break; } }
      } else if (v > 1) {
        found = refText(book, { c, v: v - 1 });
      } else if (c > 1) {
        const whole = has(refText(book, { c: c - 1, v: 1 }, { c: c - 1, v: 200 }));
        const last = whole?.per[0]?.verses.at(-1);
        if (last) found = refText(book, { c: last.chapter, v: last.verse });
      }
      if (!found || !has(found)) return reply.code(404).send({ error: 'end_of_book' });
      ref = found;
    }
    const r = resolveBible(db, ref, b.data.translations);
    if (!r.ok) return reply.code(r.status).send(r.body);
    const built = buildVerseContents(r, loc, b.data.maxChars);
    if (!built) return reply.code(404).send({ error: 'no_verses' });
    const index = Math.min(b.data.chunk, built.length - 1);
    const pick = built[index]!;
    const content = { ...pick.content, ...live.programLook() };
    const out = { content, chunks: built.length, index, book: r.ref.book, first: pick.first, last: pick.last, label: formatReference(r.ref, loc) };
    if (b.data.dryRun) return out;
    const res = live.execute('operator', { type: 'overlay.show', content: content as never });
    if (!res.ok) return reply.code(409).send({ error: res.code });
    return out;
  });
}
