import type { FastifyInstance, RouteShorthandOptions } from 'fastify';
import { z } from 'zod';
import { findDuplicateGroups, findSimilarSongs, parseSongFile, SongImportError, songFromText, songToSlides } from '@beamly/core';
import type { BeamlyDb } from '@beamly/database';
import { SongInput } from '@beamly/protocol';
import type { LiveService } from './live-service';

type Guard = RouteShorthandOptions;
export interface SongRouteCtx { app: FastifyInstance; db: BeamlyDb; live: LiveService; operatorOnly: Guard; destructive: Guard }

const idParam = z.object({ id: z.string().min(1).max(64) });
const MAX_IMPORT_FILES = 300;
const MAX_FILE_CHARS = 200_000;

export function registerSongRoutes({ app, db, live, operatorOnly, destructive }: SongRouteCtx) {
  const simQ = (s: { id?: string; title: string; sections: ReadonlyArray<{ text: string }> }) => findSimilarSongs(s, db.listSongs(), s.id);

  app.get('/api/songs', operatorOnly, async () => db.listSongs());

  app.get('/api/songs/duplicates', operatorOnly, async () => findDuplicateGroups(db.listSongs()));

  app.post('/api/songs', operatorOnly, async (req, reply) => {
    const parsed = SongInput.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_song' });
    const duplicates = simQ(parsed.data);
    const song = db.createSong(parsed.data);
    live.broadcastChanged('songs');
    return reply.code(201).send({ song, duplicates });
  });

  /** Letra colada no editor de slides: "guardar na biblioteca". */
  app.post('/api/songs/from-text', operatorOnly, async (req, reply) => {
    const b = z.object({ title: z.string().max(200), text: z.string().min(1).max(100_000) }).parse(req.body);
    let draft;
    try { draft = songFromText(b.text, b.title); } catch (e) { if (e instanceof SongImportError) return reply.code(400).send({ error: e.code }); throw e; }
    const parsed = SongInput.safeParse(draft);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_song' });
    const duplicates = simQ(parsed.data);
    const song = db.createSong(parsed.data);
    live.broadcastChanged('songs');
    return reply.code(201).send({ song, duplicates });
  });

  app.put('/api/songs/:id', operatorOnly, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const parsed = SongInput.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_song' });
    const song = db.updateSong(id, parsed.data);
    if (!song) return reply.code(404).send({ error: 'not_found' });
    live.broadcastChanged('songs');
    return { song, duplicates: simQ({ ...parsed.data, id }) };
  });

  app.put('/api/songs/:id/favorite', operatorOnly, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const { favorite } = z.object({ favorite: z.boolean() }).parse(req.body);
    if (!db.setSongFavorite(id, favorite)) return reply.code(404).send({ error: 'not_found' });
    live.broadcastChanged('songs');
    return { ok: true };
  });

  app.delete('/api/songs/:id', destructive, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!db.getSong(id)) return reply.code(404).send({ error: 'not_found' });
    db.deleteSong(id);
    live.broadcastChanged('songs');
    return reply.code(204).send();
  });

  app.get('/api/songs/:id/history', operatorOnly, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!db.getSong(id)) return reply.code(404).send({ error: 'not_found' });
    return db.songHistory(id);
  });

  /** Gera os slides do arranjo escolhido, acrescenta-os ao culto (herdando o tema do último slide) e regista o uso. */
  app.post('/api/songs/:id/insert', operatorOnly, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const b = z.object({ serviceId: z.string().min(1), arrangementId: z.string().nullable().optional(), maxLines: z.number().int().min(1).max(12).optional() }).parse(req.body);
    const song = db.getSong(id);
    if (!song) return reply.code(404).send({ error: 'not_found' });
    if (!db.getService(b.serviceId)) return reply.code(404).send({ error: 'service_not_found' });
    if (b.arrangementId && !song.arrangements.some((a) => a.id === b.arrangementId)) return reply.code(400).send({ error: 'unknown_arrangement' });
    const theme = db.listSlides(b.serviceId).at(-1)?.content.themeId ?? null;
    const contents = songToSlides(song, { arrangementId: b.arrangementId ?? null, maxLines: b.maxLines, themeId: theme });
    if (contents.length === 0) return reply.code(400).send({ error: 'empty_song' });
    const slides = db.addSlides(b.serviceId, contents);
    db.recordSongUse(id, b.serviceId);
    live.broadcastChanged('slides', b.serviceId);
    live.broadcastChanged('songs');
    return reply.code(201).send({ slides });
  });

  /** Desfazer uma importação: apaga de uma vez os louvores indicados. */
  app.post('/api/songs/delete', destructive, async (req) => {
    const { ids } = z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(1000) }).parse(req.body);
    const found = ids.filter((id) => db.getSong(id));
    for (const id of found) db.deleteSong(id);
    if (found.length) live.broadcastChanged('songs');
    return { deleted: found.length };
  });

  /** Importação em lote (OpenLyrics ou texto). Relatório por ficheiro; duplicados são saltados, a menos que se peça o contrário. */
  app.post('/api/songs/import', { ...(operatorOnly as object), bodyLimit: 30 * 1024 * 1024 }, async (req, reply) => {
    const b = z.object({
      files: z.array(z.object({ name: z.string().max(200), content: z.string().max(MAX_FILE_CHARS) })).min(1).max(MAX_IMPORT_FILES),
      keepDuplicates: z.boolean().default(false),
    }).parse(req.body);
    const known = db.listSongs();
    const report: Array<{ name: string; status: 'created' | 'duplicate' | 'error'; title?: string; songId?: string; duplicateOf?: string[]; error?: string }> = [];
    for (const f of b.files) {
      try {
        const draft = parseSongFile(f.name, f.content);
        const parsed = SongInput.safeParse(draft);
        if (!parsed.success) { report.push({ name: f.name, status: 'error', error: 'invalid_song' }); continue; }
        const dup = findSimilarSongs(parsed.data, known);
        if (dup.length > 0 && !b.keepDuplicates) { report.push({ name: f.name, status: 'duplicate', title: parsed.data.title, duplicateOf: dup }); continue; }
        const song = db.createSong(parsed.data);
        known.push(song); // ficheiros repetidos no mesmo lote também contam como duplicados
        report.push({ name: f.name, status: 'created', title: song.title, songId: song.id, ...(dup.length ? { duplicateOf: dup } : {}) });
      } catch (e) {
        report.push({ name: f.name, status: 'error', error: e instanceof SongImportError ? e.code : 'unreadable' });
      }
    }
    if (report.some((r) => r.status === 'created')) live.broadcastChanged('songs');
    return reply.code(200).send({
      report, created: report.filter((r) => r.status === 'created').length, duplicates: report.filter((r) => r.status === 'duplicate').length, errors: report.filter((r) => r.status === 'error').length,
    });
  });
}
