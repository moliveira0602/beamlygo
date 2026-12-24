import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startLocalServer, type LocalServer } from '../src/index';

const KEY = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOP';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 9)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 7)]);

const photo = (id: number, alt: string | null, extra: Record<string, unknown> = {}) => ({
  id, width: 4000, height: 2667, url: `https://www.pexels.com/photo/foto-${id}/`, photographer: `Fotógrafo ${id}`, photographer_url: `https://www.pexels.com/@fotografo-${id}`,
  alt, src: { large2x: `https://images.pexels.com/photos/${id}/large2x.jpeg`, medium: `https://images.pexels.com/photos/${id}/medium.jpeg` }, ...extra,
});
const SEARCH = {
  page: 1, per_page: 40, next_page: 'https://api.pexels.com/v1/search/?page=2',
  photos: [
    photo(1, 'Green trees near a lake under blue sky'),
    photo(2, 'A woman standing on a mountain'),
    photo(3, 'Snow covered mountains at sunrise'),
    photo(4, null),
    photo(5, 'Boat on a calm lake'),
    photo(6, 'Waterfall in a forest', { src: { large2x: 'https://evil.example.com/x.jpeg', medium: 'https://images.pexels.com/photos/6/medium.jpeg' } }),
    { id: 'lixo' },
  ],
};

const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypmp42'), Buffer.alloc(64, 3)]);
const video = (id: number, slug: string, extra: Record<string, unknown> = {}) => ({
  id, width: 3840, height: 2160, duration: 12, url: `https://www.pexels.com/video/${slug}-${id}/`, image: `https://images.pexels.com/videos/${id}/medium.jpeg`,
  user: { name: `Autor ${id}`, url: `https://www.pexels.com/@autor-${id}` },
  video_files: [
    { file_type: 'video/mp4', width: 3840, size: 90_000_000, link: `https://videos.pexels.com/video-files/${id}/uhd.mp4` },
    { file_type: 'video/mp4', width: 640, size: 900_000, link: `https://videos.pexels.com/video-files/${id}/sd.mp4` },
    { file_type: 'video/mp4', width: 1920, size: 9_000_000, link: `https://videos.pexels.com/video-files/${id}/hd.mp4` },
  ],
  ...extra,
});
const VIDEOS = { videos: [
  video(1, 'drone-view-of-a-green-forest'),
  video(2, 'people-walking-on-the-beach'),
  video(3, 'ocean-waves', { video_files: [{ file_type: 'video/mp4', width: 1920, size: 9_000_000, link: 'https://evil.example.com/a.mp4' }] }),
  { ...video(4, 'x'), url: 'https://www.pexels.com/video/4/' },
] };

let dir: string; let srv: LocalServer; let op: string;
let calls: Array<{ url: string; auth: string | null }> = [];
let mode: 'ok' | 'invalid' | 'limit' | 'down' = 'ok';

const fakeFetch: typeof fetch = async (input, init) => {
  const url = String(input);
  calls.push({ url, auth: new Headers(init?.headers).get('authorization') });
  if (mode === 'down') throw new TypeError('fetch failed');
  const u = new URL(url);
  if (u.hostname === 'api.pexels.com') {
    if (mode === 'invalid') return new Response('{}', { status: 401 });
    if (mode === 'limit') return new Response('{}', { status: 429 });
    return new Response(JSON.stringify(u.pathname.startsWith('/videos/') ? VIDEOS : SEARCH), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (u.hostname === 'videos.pexels.com') return new Response(MP4, { status: 200 });
  if (u.hostname === 'images.pexels.com') return new Response(u.pathname.includes('medium') ? PNG : JPEG, { status: 200 });
  throw new Error(`pedido inesperado a ${url}`);
};

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'beamly-pexels-'));
  calls = []; mode = 'ok';
  delete process.env.BEAMLY_PEXELS_KEY;
  srv = await startLocalServer({ dataDir: dir, version: 'test', pexelsFetch: fakeFetch });
  op = srv.issueDevice('operator', 'Studio').token;
});
afterEach(async () => { await srv.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }); });

const api = (path: string, init: RequestInit & { token?: string } = {}) => {
  const { token = op, ...rest } = init;
  return fetch(srv.url + path, { ...rest, headers: { authorization: `Bearer ${token}`, ...(rest.body ? { 'content-type': 'application/json' } : {}) } });
};
const setKey = (key: string | null) => api('/api/pexels/key', { method: 'PUT', body: JSON.stringify({ key }) });
type Search = { photos: Array<{ id: number; alt: string; photographer: string }>; hasMore: boolean; hidden: number; page: number; error?: string };

describe('Pexels (fundos de natureza)', () => {
  it('sem chave não pesquisa nem fala com a rede; a chave é validada e nunca volta ao cliente', async () => {
    expect(((await (await api('/api/pexels/status')).json()) as { configured: boolean }).configured).toBe(false);
    const r = await api('/api/pexels/search?category=forest');
    expect(r.status).toBe(412);
    expect(calls).toHaveLength(0);
    expect((await setKey('curta')).status).toBe(400);
    expect((await setKey('chave com espaços e símbolos !!! ........')).status).toBe(400);
    expect((await setKey(KEY)).status).toBe(200);
    const st = await (await api('/api/pexels/status')).text();
    expect(st).toContain('"configured":true');
    expect(st).not.toContain(KEY);
    expect((await api('/api/settings/pexels.key')).status).toBe(404); // a chave não é uma definição legível
    expect((await setKey(null)).status).toBe(200);
    expect(((await (await api('/api/pexels/status')).json()) as { configured: boolean }).configured).toBe(false);
  });

  it('vídeos: filtra pelo endereço, escolhe o MP4 até 1920 e guarda com o crédito', async () => {
    await setKey(KEY);
    const r = (await (await api('/api/pexels/search?category=forest&kind=video')).json()) as Search;
    expect(r.photos.map((p) => p.id)).toEqual([1]);
    expect(r.hidden).toBe(3);
    expect((await api('/api/pexels/thumb/1?kind=video')).status).toBe(200);
    expect((await api('/api/pexels/thumb/1')).status).toBe(404); // o id de um vídeo não vale como foto
    const used = await api('/api/pexels/use', { method: 'POST', body: JSON.stringify({ id: 1, kind: 'video' }) });
    expect(used.status).toBe(201);
    expect(((await used.json()) as { mime: string }).mime).toBe('video/mp4');
    expect(calls.filter((c) => c.url.includes('videos.pexels.com')).map((c) => [c.url.split('/').pop(), c.auth])).toEqual([['hd.mp4', null]]);
  });

  it('só devolve natureza: filtra pessoas, objetos, fotos sem texto, endereços de outros sítios e lixo', async () => {
    await setKey(KEY);
    const r = await api('/api/pexels/search?category=lake');
    expect(r.status).toBe(200);
    const body = (await r.json()) as Search;
    expect(body.photos.map((p) => p.id)).toEqual([1, 3]);
    expect(body.hidden).toBe(5);
    expect(body.hasMore).toBe(true);
    expect(JSON.stringify(body)).not.toContain(KEY);
    const sent = calls.find((c) => c.url.startsWith('https://api.pexels.com/'))!;
    expect(sent.auth).toBe(KEY);
    const q = new URL(sent.url).searchParams;
    expect(q.get('query')).toBe('lake water');
    expect(q.get('orientation')).toBe('landscape');
    expect(q.get('page')).toBe('1');
  });

  it('só aceita categorias fixas (nunca texto livre) e usa a cache da pesquisa', async () => {
    await setKey(KEY);
    expect((await api('/api/pexels/search?category=people')).status).toBe(400);
    expect((await api('/api/pexels/search?category=forest%20woman')).status).toBe(400);
    expect((await api('/api/pexels/search')).status).toBe(400);
    await api('/api/pexels/search?category=forest');
    await api('/api/pexels/search?category=forest');
    expect(calls.filter((c) => c.url.startsWith('https://api.pexels.com/'))).toHaveLength(1); // poupa a quota de 200 pedidos por hora
    await api('/api/pexels/search?category=forest&page=2');
    expect(calls.filter((c) => c.url.startsWith('https://api.pexels.com/'))).toHaveLength(2);
  });

  it('miniaturas passam pelo servidor e só de fotos de uma pesquisa recente', async () => {
    await setKey(KEY);
    expect((await api('/api/pexels/thumb/1')).status).toBe(404); // ainda não houve pesquisa
    await api('/api/pexels/search?category=sky');
    const t = await api('/api/pexels/thumb/1');
    expect(t.status).toBe(200);
    expect(t.headers.get('content-type')).toBe('image/png');
    expect((await api('/api/pexels/thumb/2')).status).toBe(404); // foto filtrada: nunca fica disponível
  });

  it('guardar uma foto: vai para a multimédia com crédito, funciona offline e nunca toca noutros sítios', async () => {
    await setKey(KEY);
    await api('/api/pexels/search?category=sunrise');
    expect((await api('/api/pexels/use', { method: 'POST', body: JSON.stringify({ id: 999 }) })).status).toBe(404);
    expect((await api('/api/pexels/use', { method: 'POST', body: JSON.stringify({ id: 2 }) })).status).toBe(404); // foto com pessoa: não foi guardada na cache
    const r = await api('/api/pexels/use', { method: 'POST', body: JSON.stringify({ id: 3 }) });
    expect(r.status).toBe(201);
    const saved = (await r.json()) as { hash: string; mime: string; credit: string };
    expect(saved.mime).toBe('image/jpeg');
    const list = (await (await api('/api/media')).json()) as Array<{ hash: string; originalName: string; credit: string; creditUrl: string }>;
    const m = list.find((x) => x.hash === saved.hash)!;
    expect(m).toMatchObject({ originalName: 'Pexels 3.jpg', credit: 'Fotógrafo 3', creditUrl: 'https://www.pexels.com/photo/foto-3/' });
    mode = 'down'; // sem internet, a foto guardada continua a servir
    const file = await api(`/media/${saved.hash}`);
    expect(file.status).toBe(200);
    expect(Buffer.from(await file.arrayBuffer()).equals(JPEG)).toBe(true);
    for (const c of calls) expect(['api.pexels.com', 'images.pexels.com']).toContain(new URL(c.url).hostname);
  });

  it('erros da Pexels e falta de internet viram respostas claras', async () => {
    await setKey(KEY);
    mode = 'invalid';
    expect(((await (await api('/api/pexels/search?category=sea')).json()) as Search).error).toBe('invalid_key');
    mode = 'limit';
    expect((await api('/api/pexels/search?category=snow')).status).toBe(429);
    mode = 'down';
    const off = await api('/api/pexels/search?category=night');
    expect(off.status).toBe(502);
    expect(((await off.json()) as Search).error).toBe('offline');
  });

  it('o telemóvel não acede aos fundos da Pexels', async () => {
    const t = srv.issueDevice('remote', 'Tel').token;
    expect((await api('/api/pexels/status', { token: t })).status).toBe(403);
    expect((await api('/api/pexels/key', { method: 'PUT', token: t, body: JSON.stringify({ key: KEY }) })).status).toBe(403);
    expect((await api('/api/pexels/search?category=sea', { token: t })).status).toBe(403);
  });

  it('a chave também pode vir da variável de ambiente', async () => {
    process.env.BEAMLY_PEXELS_KEY = KEY;
    try {
      expect(((await (await api('/api/pexels/status')).json()) as { configured: boolean; fromEnv: boolean })).toMatchObject({ configured: true, fromEnv: true, fromDefault: false });
    } finally { delete process.env.BEAMLY_PEXELS_KEY; }
  });

  it('chave por defeito embutida: configurado sem inserir nada, usada nos pedidos e nunca devolvida', async () => {
    await srv.close();
    srv = await startLocalServer({ dataDir: dir, version: 't', pexelsFetch: fakeFetch, pexelsDefaultKey: KEY });
    op = srv.issueDevice('operator', 'S').token;
    const st = (await (await fetch(`${srv.url}/api/pexels/status`, { headers: { authorization: `Bearer ${op}` } })).json()) as Record<string, unknown>;
    expect(st).toMatchObject({ configured: true, fromDefault: true });
    expect(JSON.stringify(st)).not.toContain(KEY);
    const r = await fetch(`${srv.url}/api/pexels/search?category=forest`, { headers: { authorization: `Bearer ${op}` } });
    expect(r.status).toBe(200);
    expect(JSON.stringify(await r.json())).not.toContain(KEY);
    expect(calls.at(-1)?.auth).toBe(KEY);
    // a chave do utilizador, se existir, tem prioridade sobre a embutida
    const other = 'ZYXWVUTSRQPONMLKJIHGFEDCBA9876543210zyxwvutsrqponm';
    expect((await fetch(`${srv.url}/api/pexels/key`, { method: 'PUT', headers: { authorization: `Bearer ${op}`, 'content-type': 'application/json' }, body: JSON.stringify({ key: other }) })).status).toBeLessThan(300);
    await fetch(`${srv.url}/api/pexels/search?category=lake`, { headers: { authorization: `Bearer ${op}` } });
    expect(calls.at(-1)?.auth).toBe(other);
  });
});
