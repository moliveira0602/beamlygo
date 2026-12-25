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
const VIDEO_API = 'https://api.pexels.com/videos/search';
const IMAGE_HOST = 'images.pexels.com';
const VIDEO_HOST = 'videos.pexels.com';
const PAGE_HOSTS = ['www.pexels.com', 'pexels.com'];
const KEY_SETTING = 'pexels.key';
const MAX_THUMB = 2 * 1024 * 1024;
const MAX_IMAGE = 25 * 1024 * 1024;
const MAX_VIDEO = 60 * 1024 * 1024;
const MAX_VIDEO_WIDTH = 1920; // o palco é 1920×1080: acima disso só pesa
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
const RawVideo = z.object({
  id: z.number().int().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  duration: z.number().nonnegative(),
  url: z.string(),
  image: z.string(),
  user: z.object({ name: z.string().max(200), url: z.string() }),
  video_files: z.array(z.unknown()),
});
const RawFile = z.object({ file_type: z.string(), width: z.number().int().positive(), size: z.number().int().positive().nullish(), link: z.string() });
const RawSearch = z.object({ photos: z.array(z.unknown()).optional(), videos: z.array(z.unknown()).optional(), next_page: z.string().optional() });
const Kind = z.enum(['photo', 'video']).default('photo');
type Kind = z.infer<typeof Kind>;

/** O melhor MP4 para o palco: o mais largo até 1920 que caiba no limite. */
function pickVideoFile(files: unknown[]): string | null {
  const ok = files.flatMap((f) => {
    const p = RawFile.safeParse(f);
    return p.success && p.data.file_type === 'video/mp4' && p.data.width <= MAX_VIDEO_WIDTH && (p.data.size ?? 0) <= MAX_VIDEO && hostOk(p.data.link, [VIDEO_HOST]) ? [p.data] : [];
  });
  return ok.sort((a, b) => b.width - a.width)[0]?.link ?? null;
}

/** Os vídeos não trazem descrição: o filtro de natureza usa as palavras do endereço. "drone" é só o modo de filmar. */
function videoTitle(url: string): string {
  const slug = /\/video\/([^/]+?)-?\d+\/?$/.exec(url)?.[1] ?? '';
  return slug.split('-').filter((w) => w !== 'drone').join(' ');
}

/** Serve para fotos e vídeos (`duration` em segundos só nos vídeos). */
export interface PexelsPhotoDto { id: number; alt: string; width: number; height: number; photographer: string; photographerUrl: string; pageUrl: string; duration?: number }
interface Entry extends PexelsPhotoDto { thumbUrl: string; fullUrl: string }

/** Fotos da Pexels como fundos. Só natureza: categorias fixas + filtro pelo texto alternativo. A chave nunca sai do servidor. */
export function registerPexelsRoutes(c: PexelsRouteCtx) {
  const { app, db, live, media } = c;
  const doFetch = c.fetchImpl ?? fetch;
  const found = new Map<string, Entry>(); // chave `tipo:id`
  const searches = new Map<string, { at: number; body: { photos: PexelsPhotoDto[]; page: number; hasMore: boolean; hidden: number } }>();

  // Ordem: variável de ambiente > chave guardada pelo utilizador > chave por defeito embutida na build (opcional).
  const defaultKey = (c.defaultKey ?? '').trim();
  const apiKey = (): string | null => process.env.BEAMLY_PEXELS_KEY?.trim() || db.getSetting<string | null>(KEY_SETTING, null) || (KEY_RE.test(defaultKey) ? defaultKey : null);
  const remember = (kind: Kind, e: Entry) => {
    const k = `${kind}:${e.id}`;
    found.delete(k);
    found.set(k, e);
    while (found.size > MAX_PHOTOS_CACHED) found.delete(found.keys().next().value as string);
  };

  /** Lê aos bocados e desiste assim que passa o limite, mesmo sem content-length. */
  async function readLimited(res: Response, limit: number): Promise<Buffer | 'too_big' | null> {
    if (!res.body) return null;
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > limit) return 'too_big'; // sair do ciclo cancela o resto da transferência
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async function download(url: string, limit: number, host = IMAGE_HOST, ms = 30_000): Promise<Buffer | 'too_big' | null> {
    if (!hostOk(url, [host])) return null;
    const res = await doFetch(url, { signal: AbortSignal.timeout(ms), redirect: 'error' }).catch(() => null);
    if (!res || !res.ok) return null;
    if (Number(res.headers.get('content-length') ?? 0) > limit) return 'too_big';
    return readLimited(res, limit).catch(() => null); // ligação cortada a meio
  }

  app.get('/api/pexels/status', c.operatorOnly, async () => ({ configured: !!apiKey(), fromEnv: !!process.env.BEAMLY_PEXELS_KEY?.trim(), fromDefault: !process.env.BEAMLY_PEXELS_KEY?.trim() && !db.getSetting<string | null>(KEY_SETTING, null) && KEY_RE.test(defaultKey) }));

  app.put('/api/pexels/key', c.destructive, async (req, reply) => {
    const { key } = z.object({ key: z.string().trim().regex(KEY_RE).nullable() }).parse(req.body);
    db.setSetting(KEY_SETTING, key);
    searches.clear();
    return reply.code(200).send({ configured: !!apiKey() });
  });

  app.get('/api/pexels/search', c.operatorOnly, async (req, reply) => {
    const q = z.object({ category: z.string(), page: z.coerce.number().int().min(1).max(40).default(1), kind: Kind }).safeParse(req.query);
    const cat = q.success ? PEXELS_CATEGORIES.find((x) => x.id === q.data.category) : undefined;
    if (!q.success || !cat) return reply.code(400).send({ error: 'bad_category' });
    const key = apiKey();
    if (!key) return reply.code(412).send({ error: 'no_key' });

    const kind = q.data.kind;
    const ck = `${kind}:${cat.id}:${q.data.page}`;
    const hit = searches.get(ck);
    if (hit && Date.now() - hit.at < SEARCH_TTL_MS) return hit.body;

    const url = `${kind === 'video' ? VIDEO_API : API}?${new URLSearchParams({ query: cat.query, orientation: 'landscape', size: kind === 'video' ? 'medium' : 'large', per_page: String(PER_PAGE), page: String(q.data.page) })}`;
    const res = await doFetch(url, { headers: { Authorization: key }, signal: AbortSignal.timeout(12_000), redirect: 'error' }).catch(() => null);
    if (!res) return reply.code(502).send({ error: 'offline' });
    if (res.status === 401 || res.status === 403) return reply.code(401).send({ error: 'invalid_key' });
    if (res.status === 429) return reply.code(429).send({ error: 'rate_limited' });
    if (!res.ok) return reply.code(502).send({ error: 'upstream' });
    const parsed = RawSearch.safeParse(await res.json().catch(() => null));
    const items = parsed.success ? (kind === 'video' ? parsed.data.videos : parsed.data.photos) : undefined;
    if (!parsed.success || !items) return reply.code(502).send({ error: 'upstream' });

    const kept: PexelsPhotoDto[] = [];
    let hidden = 0;
    for (const item of items) {
      if (kind === 'video') {
        const v = RawVideo.safeParse(item);
        const file = v.success ? pickVideoFile(v.data.video_files) : null;
        const title = v.success ? videoTitle(v.data.url) : '';
        if (!v.success || !file || !hostOk(v.data.url, PAGE_HOSTS) || !hostOk(v.data.image, [IMAGE_HOST]) || !isNaturePhoto(title)) { hidden += 1; continue; }
        const r = v.data;
        const dto: PexelsPhotoDto = {
          id: r.id, alt: title.slice(0, 200), width: r.width, height: r.height, duration: Math.round(r.duration), photographer: r.user.name,
          photographerUrl: hostOk(r.user.url, PAGE_HOSTS) ? r.user.url : r.url, pageUrl: r.url,
        };
        remember(kind, { ...dto, thumbUrl: r.image, fullUrl: file });
        kept.push(dto);
        continue;
      }
      const p = RawPhoto.safeParse(item);
      if (!p.success) { hidden += 1; continue; }
      const r = p.data;
      // Só aceitamos endereços da Pexels, e só natureza (segundo o texto alternativo).
      if (!hostOk(r.src.medium, [IMAGE_HOST]) || !hostOk(r.src.large2x, [IMAGE_HOST]) || !hostOk(r.url, PAGE_HOSTS) || !isNaturePhoto(r.alt)) { hidden += 1; continue; }
      const dto: PexelsPhotoDto = {
        id: r.id, alt: (r.alt ?? '').slice(0, 200), width: r.width, height: r.height, photographer: r.photographer,
        photographerUrl: hostOk(r.photographer_url, PAGE_HOSTS) ? r.photographer_url : r.url, pageUrl: r.url,
      };
      remember(kind, { ...dto, thumbUrl: r.src.medium, fullUrl: r.src.large2x });
      kept.push(dto);
    }
    const body = { photos: kept, page: q.data.page, hasMore: !!parsed.data.next_page, hidden };
    searches.set(ck, { at: Date.now(), body });
    return body;
  });

  /** Miniatura por intermédio do servidor (a app não carrega imagens externas). Só fotos vindas de uma pesquisa recente. */
  app.get('/api/pexels/thumb/:id', c.operatorOnly, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int().positive() }).parse(req.params);
    const { kind } = z.object({ kind: Kind }).parse(req.query);
    const e = found.get(`${kind}:${id}`);
    if (!e) return reply.code(404).send({ error: 'expired' });
    const buf = await download(e.thumbUrl, MAX_THUMB);
    const type = buf && buf !== 'too_big' ? sniffMime(buf) : null;
    if (!buf || buf === 'too_big' || !type || !type.mime.startsWith('image/')) return reply.code(502).send({ error: 'upstream' });
    return reply.header('Content-Type', type.mime).header('Cache-Control', 'private, max-age=3600').send(buf);
  });

  /** Guarda a foto ou o vídeo como fundo (fica em disco, funciona sem internet) com o crédito do autor. */
  app.post('/api/pexels/use', c.operatorOnly, async (req, reply) => {
    const { id, kind } = z.object({ id: z.number().int().positive(), kind: Kind }).parse(req.body);
    const e = found.get(`${kind}:${id}`);
    if (!e) return reply.code(404).send({ error: 'expired' });
    const buf = kind === 'video' ? await download(e.fullUrl, MAX_VIDEO, VIDEO_HOST, 180_000) : await download(e.fullUrl, MAX_IMAGE);
    if (buf === 'too_big') return reply.code(413).send({ error: 'too_big' });
    const type = buf ? sniffMime(buf) : null;
    const accepted = kind === 'video' ? ['video/mp4'] : ['image/jpeg', 'image/png', 'image/webp'];
    if (!buf || !type || !accepted.includes(type.mime)) return reply.code(502).send({ error: 'upstream' });
    const stored = media.put(buf);
    db.registerMedia({ ...stored, originalName: `Pexels ${e.id}.${type.ext}`, credit: e.photographer, creditUrl: e.pageUrl });
    live.broadcastChanged('media');
    return reply.code(201).send({ hash: stored.hash, mime: stored.mime, size: stored.size, credit: e.photographer });
  });
}
