import type { FastifyInstance, RouteShorthandOptions } from 'fastify';
import { z } from 'zod';
import { isNaturePhoto, PEXELS_CATEGORIES } from '@beamly/core';
import type { BeamlyDb } from '@beamly/database';
import type { LiveService } from './live-service';
import { sniffMime, type MediaStore } from './media';

type Guard = RouteShorthandOptions;
const KEY_RE = /^[\w-]{20,200}$/;

export interface PexelsRouteCtx {
  /** chave por defeito embutida na build (nunca vai para o Git); o utilizador pode sobrepor com a sua */
  defaultKey?: string;
  app: FastifyInstance;
  db: BeamlyDb;
  live: LiveService;
  media: MediaStore;
  operatorOnly: Guard;
  /** operador + Safe Mode (guardar a chave é uma alteração de definições) */
  destructive: Guard;
  /** só para testes: substitui o `fetch` (nunca há pedidos de rede nos testes) */
  fetchImpl?: typeof fetch;
}

const API = 'https://api.pexels.com/v1/search';
const IMAGE_HOST = 'images.pexels.com';
const PAGE_HOSTS = ['www.pexels.com', 'pexels.com'];
const KEY_SETTING = 'pexels.key';
const MAX_THUMB = 2 * 1024 * 1024;
const MAX_IMAGE = 25 * 1024 * 1024;
const SEARCH_TTL_MS = 10 * 60 * 1000;
const MAX_PHOTOS_CACHED = 800;
const PER_PAGE = 40;

const hostOk = (url: string, hosts: string[]): boolean => {
  try { const u = new URL(url); return u.protocol === 'https:' && hosts.includes(u.hostname); } catch { return false; }
};

const RawPhoto = z.object({
  id: z.number().int().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  url: z.string(),
  photographer: z.string().max(200),
  photographer_url: z.string(),
  alt: z.string().nullish(),
  src: z.object({ large2x: z.string(), medium: z.string() }),
});
const RawSearch = z.object({ photos: z.array(z.unknown()), next_page: z.string().optional() });

export interface PexelsPhotoDto { id: number; alt: string; width: number; height: number; photographer: string; photographerUrl: string; pageUrl: string }
interface Entry extends PexelsPhotoDto { thumbUrl: string; fullUrl: string }

/** Fotos da Pexels como fundos. Só natureza: categorias fixas + filtro pelo texto alternativo. A chave nunca sai do servidor. */
export function registerPexelsRoutes(c: PexelsRouteCtx) {
  const { app, db, live, media } = c;
  const doFetch = c.fetchImpl ?? fetch;
  const photos = new Map<number, Entry>();
  const searches = new Map<string, { at: number; body: { photos: PexelsPhotoDto[]; page: number; hasMore: boolean; hidden: number } }>();

  // Ordem: variável de ambiente > chave guardada pelo utilizador > chave por defeito embutida na build (opcional).
  const defaultKey = (c.defaultKey ?? '').trim();
  const apiKey = (): string | null => process.env.BEAMLY_PEXELS_KEY?.trim() || db.getSetting<string | null>(KEY_SETTING, null) || (KEY_RE.test(defaultKey) ? defaultKey : null);
  const remember = (e: Entry) => {
    photos.delete(e.id);
    photos.set(e.id, e);
    while (photos.size > MAX_PHOTOS_CACHED) photos.delete(photos.keys().next().value as number);
  };

  async function download(url: string, limit: number): Promise<Buffer | 'too_big' | null> {
    if (!hostOk(url, [IMAGE_HOST])) return null;
    const res = await doFetch(url, { signal: AbortSignal.timeout(30_000), redirect: 'error' }).catch(() => null);
    if (!res || !res.ok) return null;
    if (Number(res.headers.get('content-length') ?? 0) > limit) return 'too_big';
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > limit ? 'too_big' : buf;
  }

  app.get('/api/pexels/status', c.operatorOnly, async () => ({ configured: !!apiKey(), fromEnv: !!process.env.BEAMLY_PEXELS_KEY?.trim(), fromDefault: !process.env.BEAMLY_PEXELS_KEY?.trim() && !db.getSetting<string | null>(KEY_SETTING, null) && KEY_RE.test(defaultKey) }));

  app.put('/api/pexels/key', c.destructive, async (req, reply) => {
    const { key } = z.object({ key: z.string().trim().regex(KEY_RE).nullable() }).parse(req.body);
    db.setSetting(KEY_SETTING, key);
    searches.clear();
    return reply.code(200).send({ configured: !!apiKey() });
  });

  app.get('/api/pexels/search', c.operatorOnly, async (req, reply) => {
    const q = z.object({ category: z.string(), page: z.coerce.number().int().min(1).max(40).default(1) }).safeParse(req.query);
    const cat = q.success ? PEXELS_CATEGORIES.find((x) => x.id === q.data.category) : undefined;
    if (!q.success || !cat) return reply.code(400).send({ error: 'bad_category' });
    const key = apiKey();
    if (!key) return reply.code(412).send({ error: 'no_key' });

    const ck = `${cat.id}:${q.data.page}`;
    const hit = searches.get(ck);
    if (hit && Date.now() - hit.at < SEARCH_TTL_MS) return hit.body;

    const url = `${API}?${new URLSearchParams({ query: cat.query, orientation: 'landscape', size: 'large', per_page: String(PER_PAGE), page: String(q.data.page) })}`;
    const res = await doFetch(url, { headers: { Authorization: key }, signal: AbortSignal.timeout(12_000), redirect: 'error' }).catch(() => null);
    if (!res) return reply.code(502).send({ error: 'offline' });
    if (res.status === 401 || res.status === 403) return reply.code(401).send({ error: 'invalid_key' });
    if (res.status === 429) return reply.code(429).send({ error: 'rate_limited' });
    if (!res.ok) return reply.code(502).send({ error: 'upstream' });
    const parsed = RawSearch.safeParse(await res.json().catch(() => null));
    if (!parsed.success) return reply.code(502).send({ error: 'upstream' });

    const kept: PexelsPhotoDto[] = [];
    let hidden = 0;
    for (const item of parsed.data.photos) {
      const p = RawPhoto.safeParse(item);
      if (!p.success) { hidden += 1; continue; }
      const r = p.data;
      // Só aceitamos endereços da Pexels, e só natureza (segundo o texto alternativo).
      if (!hostOk(r.src.medium, [IMAGE_HOST]) || !hostOk(r.src.large2x, [IMAGE_HOST]) || !hostOk(r.url, PAGE_HOSTS) || !isNaturePhoto(r.alt)) { hidden += 1; continue; }
      const dto: PexelsPhotoDto = {
        id: r.id, alt: (r.alt ?? '').slice(0, 200), width: r.width, height: r.height, photographer: r.photographer,
        photographerUrl: hostOk(r.photographer_url, PAGE_HOSTS) ? r.photographer_url : r.url, pageUrl: r.url,
      };
      remember({ ...dto, thumbUrl: r.src.medium, fullUrl: r.src.large2x });
      kept.push(dto);
    }
    const body = { photos: kept, page: q.data.page, hasMore: !!parsed.data.next_page, hidden };
    searches.set(ck, { at: Date.now(), body });
    return body;
  });

  /** Miniatura por intermédio do servidor (a app não carrega imagens externas). Só fotos vindas de uma pesquisa recente. */
  app.get('/api/pexels/thumb/:id', c.operatorOnly, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const e = photos.get(id);
    if (!e) return reply.code(404).send({ error: 'expired' });
    const buf = await download(e.thumbUrl, MAX_THUMB);
    const type = buf && buf !== 'too_big' ? sniffMime(buf) : null;
    if (!buf || buf === 'too_big' || !type || !type.mime.startsWith('image/')) return reply.code(502).send({ error: 'upstream' });
    return reply.header('Content-Type', type.mime).header('Cache-Control', 'private, max-age=3600').send(buf);
  });

  /** Guarda a foto como fundo (fica em disco, funciona sem internet) com o crédito do fotógrafo. */
  app.post('/api/pexels/use', c.operatorOnly, async (req, reply) => {
    const { id } = z.object({ id: z.number().int().positive() }).parse(req.body);
    const e = photos.get(id);
    if (!e) return reply.code(404).send({ error: 'expired' });
    const buf = await download(e.fullUrl, MAX_IMAGE);
    if (buf === 'too_big') return reply.code(413).send({ error: 'too_big' });
    const type = buf ? sniffMime(buf) : null;
    if (!buf || !type || !['image/jpeg', 'image/png', 'image/webp'].includes(type.mime)) return reply.code(502).send({ error: 'upstream' });
    const stored = media.put(buf);
    db.registerMedia({ ...stored, originalName: `Pexels ${e.id}.${type.ext}`, credit: e.photographer, creditUrl: e.pageUrl });
    live.broadcastChanged('media');
    return reply.code(201).send({ hash: stored.hash, mime: stored.mime, size: stored.size, credit: e.photographer });
  });
}
