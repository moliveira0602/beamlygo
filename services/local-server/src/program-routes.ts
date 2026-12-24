import type { FastifyInstance, RouteShorthandOptions } from 'fastify';
import { z } from 'zod';
import { parseProgram, PROGRAM_LIMITS, songTitleKey, songToSlides, type ProgramDraft, type ProgramItem } from '@beamly/core';
import type { BeamlyDb } from '@beamly/database';
import { MomentKind, type Song, type SlideContentInput } from '@beamly/protocol';
import { bibleLocale, buildVerseContents, resolveBible } from './bible-routes';
import { DocumentError, documentLines, MAX_DOCUMENT_BYTES } from './document-text';
import type { LiveService } from './live-service';

export interface ProgramRouteCtx {
  app: FastifyInstance;
  db: BeamlyDb;
  live: LiveService;
  /** só o operador neste computador: o documento e as notas nunca passam pela rede */
  localOperator: RouteShorthandOptions;
}

/** O que o item vai dar ao criar o culto: o louvor da biblioteca e a passagem na tradução escolhida. */
export interface ProgramItemMatch extends ProgramItem { songTitle?: string | null; found?: boolean }

const CreateBody = z.object({
  name: z.string().trim().min(1).max(200),
  translation: z.string().max(80).nullable().default(null),
  locale: z.string().max(8).optional(),
  moments: z.array(z.object({
    kind: MomentKind,
    title: z.string().trim().min(1).max(120),
    responsible: z.string().max(120).default(''),
    plannedSeconds: z.number().int().min(0).max(24 * 3600).default(0),
    notes: z.string().max(5000).default(''),
    items: z.array(z.object({ kind: z.enum(['song', 'verse', 'topic', 'notice']), text: z.string().trim().min(1).max(500) })).max(PROGRAM_LIMITS.items),
  })).min(1).max(PROGRAM_LIMITS.moments),
});

/** Título igual (sem acentos); também experimenta sem o autor ou o tom ("Título - Autor", "Título (G)"). */
function findSong(songs: readonly Song[], text: string): Song | undefined {
  for (const title of [text, text.replace(/\s*\([^)]*\)\s*$/, ''), text.split(/\s+[–—-]\s+/)[0]!]) {
    const key = songTitleKey(title);
    const hit = key ? songs.find((s) => songTitleKey(s.title) === key) : undefined;
    if (hit) return hit;
  }
  return undefined;
}

export function registerProgramRoutes({ app, db, live, localOperator }: ProgramRouteCtx) {
  const match = (draft: ProgramDraft, translation: string | null) => {
    const songs = db.listSongs();
    return {
      ...draft,
      moments: draft.moments.map((m) => ({
        ...m,
        items: m.items.map((it): ProgramItemMatch => {
          if (it.kind === 'song') return { ...it, songTitle: findSong(songs, it.text)?.title ?? null };
          if (it.kind === 'verse') {
            const r = translation ? resolveBible(db, it.text, [translation]) : null;
            return { ...it, found: !!r?.ok && (r.per[0]?.verses.length ?? 0) > 0 };
          }
          return it;
        }),
      })),
    };
  };

  /** Lê o documento (ou o texto colado) e devolve o rascunho. NÃO grava nada, nem o documento. */
  app.post('/api/program/parse', { ...(localOperator as object), bodyLimit: MAX_DOCUMENT_BYTES + 1024 }, async (req, reply) => {
    const q = z.object({ t: z.string().max(80).optional(), loc: z.string().max(8).optional() }).parse(req.query);
    const loc = bibleLocale(db, q.loc);
    let lines: string[];
    try {
      if (Buffer.isBuffer(req.body)) lines = await documentLines(req.body);
      else {
        const b = z.object({ text: z.string().min(1).max(200_000) }).safeParse(req.body);
        if (!b.success) return reply.code(400).send({ error: 'bad_request' });
        lines = b.data.text.split(/\r?\n/);
      }
    } catch (e) {
      if (e instanceof DocumentError) return reply.code(400).send({ error: e.code });
      throw e;
    }
    return match(parseProgram(lines, loc), q.t ?? null);
  });

  /** Cria o culto a partir do rascunho já revisto. Tudo ou nada; só acrescenta, por isso é permitido em Safe Mode. */
  app.post('/api/program/create', localOperator, async (req, reply) => {
    const parsed = CreateBody.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'bad_request' });
    const b = parsed.data;
    if (b.translation && !db.getBible(b.translation)) return reply.code(404).send({ error: 'unknown_translation' });
    const loc = bibleLocale(db, b.locale);
    const songs = db.listSongs();
    const report = { songsFound: 0, songsMissing: 0, versesMissing: 0, slides: 0 };

    const base = (kind: SlideContentInput['kind'], title: string, text: string): SlideContentInput =>
      ({ kind, title: title.slice(0, 200), text, reference: null, groupLabel: null });

    const service = db.tx(() => {
      const created = db.createService(b.name);
      const used = new Set<string>();
      for (const m of b.moments) {
        const moment = db.createMoment(created.id, { kind: m.kind, title: m.title, responsible: m.responsible, notes: m.notes, plannedSeconds: m.plannedSeconds });
        const contents: SlideContentInput[] = [];
        for (const it of m.items) {
          if (it.kind === 'song') {
            const song = findSong(songs, it.text);
            const slides = song ? songToSlides(song) : [];
            if (song && slides.length) { contents.push(...slides); used.add(song.id); report.songsFound++; }
            else {
              // sem a letra na biblioteca fica só o título, para o operador completar (nunca se inventa letra)
              contents.push({ ...base('song', it.text, it.text), groupLabel: it.text.slice(0, 200) });
              report.songsMissing++;
            }
          } else if (it.kind === 'verse') {
            const r = b.translation ? resolveBible(db, it.text, [b.translation]) : null;
            const built = r?.ok ? buildVerseContents(r, loc, 280) : null;
            if (built) contents.push(...built.map((x) => x.content));
            else { contents.push({ ...base('verse', it.text, it.text), reference: it.text.slice(0, 200) }); report.versesMissing++; }
          } else contents.push(base(it.kind, m.title, it.text));
        }
        if (contents.length) report.slides += db.addSlides(created.id, contents, [], moment.id).length;
      }
      for (const id of used) db.recordSongUse(id, created.id);
      return db.getService(created.id)!;
    });
    live.broadcastChanged('services');
    live.broadcastChanged('songs');
    return reply.code(201).send({ service, report });
  });
}
