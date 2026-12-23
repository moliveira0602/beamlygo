import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startLocalServer, type LocalServer } from '../src/index';
import { isLanAllowedRoute } from '../src/security';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 7)]);
let dir: string;
let srv: LocalServer;
let op: string; // token do operador
const dirs: string[] = [];

async function boot(dataDir = dir) {
  srv = await startLocalServer({ dataDir, version: 'test' });
  op = srv.issueDevice('operator', 'Studio').token;
  return srv;
}
beforeEach(async () => { dir = mkdtempSync(join(tmpdir(), 'beamly-srv-')); dirs.push(dir); await boot(); });
afterEach(async () => { await srv.close().catch(() => {}); while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

const api = (path: string, init: RequestInit & { token?: string; origin?: string } = {}) => {
  const { token = op, origin, ...rest } = init;
  return fetch(srv.url + path, { ...rest, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(origin ? { origin } : {}), ...(rest.body ? { 'content-type': 'application/json' } : {}), ...(rest.headers as object) } });
};
const json = (b: unknown) => JSON.stringify(b);
const content = (text: string, extra = {}) => ({ kind: 'song', title: 'B', text, reference: null, groupLabel: null, backgroundMediaId: null, ...extra });

async function makeService(n = 3) {
  const s = await (await api('/api/services', { method: 'POST', body: json({ name: 'Domingo' }) })).json() as { id: string };
  const slides = await (await api(`/api/services/${s.id}/slides`, { method: 'POST', body: json({ contents: Array.from({ length: n }, (_, i) => content(`Slide ${i + 1}`)), notes: ['nota secreta 1'] }) })).json() as Array<{ id: string }>;
  return { service: s, slides };
}

interface Conn { ws: WebSocket; msgs: any[]; send: (command: unknown, id?: string) => string; next: (pred: (m: any) => boolean) => Promise<any> }
async function connect(token: string, origin?: string): Promise<Conn> {
  const ws = new WebSocket(srv.url.replace('http', 'ws') + '/ws', { headers: { authorization: `Bearer ${token}`, ...(origin ? { origin } : {}) } });
  const msgs: any[] = [];
  const waiters: Array<{ pred: (m: any) => boolean; res: (m: any) => void }> = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d.toString()); msgs.push(m);
    for (const w of [...waiters]) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.res(m); }
  });
  await new Promise<void>((res, rej) => { ws.once('open', () => res()); ws.once('error', rej); ws.once('unexpected-response', (_r, resp) => rej(new Error(`HTTP ${resp.statusCode}`))); });
  return {
    ws, msgs,
    send: (command, id = randomUUID()) => { ws.send(JSON.stringify({ v: 1, id, command })); return id; },
    next: (pred) => new Promise((res) => { const f = msgs.find(pred); if (f) return res(f); waiters.push({ pred, res }); setTimeout(() => res(undefined), 3000); }),
  };
}

describe('autenticação e isolamento', () => {
  it('rejeita pedidos sem token ou com token inválido', async () => {
    expect((await api('/api/services', { token: '' })).status).toBe(401);
    expect((await api('/api/services', { token: 'falso' })).status).toBe(401);
    expect((await api('/api/services')).status).toBe(200);
  });
  it('/healthz é público mas não revela dados', async () => {
    const r = await fetch(srv.url + '/healthz');
    expect(await r.json()).toEqual({ ok: true, version: 'test' });
  });
  it('rejeita Host que não seja local (DNS rebinding)', async () => {
    const r = await fetch(srv.url + '/healthz', { headers: { host: 'evil.example.com' } }).catch(() => null);
    // fetch ignora o header Host; usar http.request
    const http = await import('node:http');
    const status = await new Promise<number>((res) => {
      const rq = http.request({ host: '127.0.0.1', port: srv.port, path: '/healthz', headers: { host: 'evil.example.com' } }, (rs) => res(rs.statusCode!));
      rq.end();
    });
    expect(status).toBe(421);
    void r;
  });
  it('rejeita Origin de outro site em POST (CSRF)', async () => {
    const r = await api('/api/services', { method: 'POST', body: json({ name: 'x' }), origin: 'https://evil.example.com' });
    expect(r.status).toBe(403);
  });
  it('WebSocket de outra origem é recusado mesmo com token (CSWSH)', async () => {
    await expect(connect(op, 'https://evil.example.com')).rejects.toThrow(/403/);
  });
  it('WebSocket sem token é recusado', async () => {
    await expect(connect('')).rejects.toThrow(/401/);
  });
  it('cabeçalhos de segurança presentes', async () => {
    const r = await fetch(srv.url + '/healthz');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('x-frame-options')).toBe('DENY');
  });
});

describe('papéis (RBAC verificado no servidor)', () => {
  it('remote não pode criar/apagar cultos nem ver dispositivos, mas lê slides sem notas', async () => {
    const { service } = await makeService();
    const remote = srv.issueDevice('remote', 'Tel').token;
    expect((await api('/api/services', { token: remote, method: 'POST', body: json({ name: 'x' }) })).status).toBe(403);
    expect((await api('/api/devices', { token: remote })).status).toBe(403);
    expect((await api(`/api/services/${service.id}`, { token: remote, method: 'DELETE' })).status).toBe(403);
    const slides = await (await api(`/api/services/${service.id}/slides`, { token: remote })).json() as Array<{ note: string }>;
    expect(slides.every((s) => s.note === '')).toBe(true);
  });
  it('display não acede à API de gestão', async () => {
    const d = srv.issueDevice('display', 'Sala').token;
    expect((await api('/api/services', { token: d })).status).toBe(403);
    expect((await api('/api/library', { token: d })).status).toBe(403);
  });
  it('dispositivo revogado perde acesso e a ligação WS é cortada', async () => {
    const { device, token } = srv.issueDevice('remote', 'Tel');
    const c = await connect(token);
    const closed = new Promise<number>((r) => c.ws.once('close', (code) => r(code)));
    expect((await api(`/api/devices/${device.id}`, { method: 'DELETE' })).status).toBe(204);
    expect(await closed).toBe(4401);
    expect((await api('/api/services', { token })).status).toBe(401);
  });
  it('emparelhamento: código de uso único troca por cookie httpOnly', async () => {
    const { code } = await (await api('/api/devices/pair', { method: 'POST', body: json({ role: 'remote', name: 'iPad' }) })).json() as { code: string };
    const r1 = await fetch(srv.url + '/api/pair/redeem', { method: 'POST', headers: { 'content-type': 'application/json' }, body: json({ code }) });
    expect(r1.status).toBe(200);
    const cookie = r1.headers.get('set-cookie')!;
    expect(cookie).toMatch(/beamly_token=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    const r2 = await fetch(srv.url + '/api/pair/redeem', { method: 'POST', headers: { 'content-type': 'application/json' }, body: json({ code }) });
    expect(r2.status).toBe(400);
    const me = await fetch(srv.url + '/api/me', { headers: { cookie: cookie.split(';')[0]! } });
    expect((await me.json() as { role: string }).role).toBe('remote');
  });
});

describe('estado ao vivo por WebSocket', () => {
  it('Preview só vai para o ar com Take; Display nunca vê notas nem preview', async () => {
    const { service, slides } = await makeService();
    const operator = await connect(op);
    const display = await connect(srv.issueDevice('display', 'Sala').token);
    operator.send({ type: 'service.load', serviceId: service.id });
    operator.send({ type: 'preview.select', slideId: slides[1]!.id });
    const st = await operator.next((m) => m.type === 'state' && m.state.preview?.slideId === slides[1]!.id);
    expect(st.state.live).toBeNull();
    expect(st.previewSlide.note).toBe('');
    // Display ainda sem nada no ar
    expect(display.msgs.filter((m) => m.type === 'state').every((m) => m.liveSlide === null)).toBe(true);
    operator.send({ type: 'live.take' });
    const onAir = await display.next((m) => m.type === 'state' && m.liveSlide);
    expect(onAir.liveSlide.content.text).toBe('Slide 2');
    expect(JSON.stringify(onAir)).not.toContain('nota secreta');
    expect(onAir.state.preview).toBeNull();
    expect(onAir.previewSlide).toBeNull();
  });

  it('comando duplicado (mesmo id) é ignorado e confirmado como duplicado', async () => {
    const { service } = await makeService();
    const c = await connect(op);
    c.send({ type: 'service.load', serviceId: service.id });
    const id = c.send({ type: 'live.next' });
    await c.next((m) => m.type === 'ack' && m.id === id);
    const seqBefore = srv.live.current.seq;
    c.ws.send(JSON.stringify({ v: 1, id, command: { type: 'live.next' } }));
    const dup = await c.next((m) => m.type === 'ack' && m.id === id && m.duplicate);
    expect(dup.duplicate).toBe(true);
    expect(srv.live.current.seq).toBe(seqBefore);
  });

  it('remote só executa comandos permitidos', async () => {
    const { service } = await makeService();
    const op1 = await connect(op);
    op1.send({ type: 'service.load', serviceId: service.id });
    const remote = await connect(srv.issueDevice('remote', 'Tel').token);
    const bad = remote.send({ type: 'live.direct', on: true });
    const nack = await remote.next((m) => m.type === 'nack' && m.id === bad);
    expect(nack.code).toBe('forbidden');
    const ok = remote.send({ type: 'live.next' });
    expect((await remote.next((m) => m.type === 'ack' && m.id === ok)).ok).toBe(true);
  });

  it('mensagens inválidas ou grandes não derrubam o servidor', async () => {
    const c = await connect(op);
    c.ws.send('não é json');
    c.ws.send(JSON.stringify({ v: 1, id: 'abcdefgh', command: { type: 'hack' } }));
    const nack = await c.next((m) => m.type === 'nack');
    expect(nack.code).toBe('bad_message');
    const closed = new Promise<number>((r) => c.ws.once('close', (code) => r(code)));
    c.ws.send('x'.repeat(20_000));
    expect(await closed).toBe(1009);
    expect((await fetch(srv.url + '/healthz')).status).toBe(200);
  });

  it('editar um slide no ar NÃO altera o Display até novo Take', async () => {
    const { service, slides } = await makeService();
    const c = await connect(op);
    const display = await connect(srv.issueDevice('display', 'Sala').token);
    c.send({ type: 'service.load', serviceId: service.id });
    c.send({ type: 'live.goto', slideId: slides[0]!.id });
    await display.next((m) => m.liveSlide?.content.text === 'Slide 1');
    const r = await api(`/api/slides/${slides[0]!.id}`, { method: 'PATCH', body: json({ content: content('EDITADO') }) });
    expect(((await r.json()) as { rev: number }).rev).toBe(2);
    await new Promise((r2) => setTimeout(r2, 150));
    const last = [...display.msgs].reverse().find((m) => m.type === 'state');
    expect(last.liveSlide.content.text).toBe('Slide 1');
    c.send({ type: 'preview.select', slideId: slides[0]!.id });
    c.send({ type: 'live.take' });
    await display.next((m) => m.liveSlide?.content.text === 'EDITADO');
  });
});

describe('recuperação após reinício', () => {
  it('após reinício o Display fica em preto até o operador confirmar', async () => {
    const { service, slides } = await makeService();
    const c = await connect(op);
    c.send({ type: 'service.load', serviceId: service.id });
    c.send({ type: 'live.goto', slideId: slides[1]!.id });
    await c.next((m) => m.type === 'state' && m.state.live?.slideId === slides[1]!.id);
    await srv.close(); // simula encerramento

    await boot(dir); // reabre a MESMA pasta de dados
    const operator = await connect(op);
    const display = await connect(srv.issueDevice('display', 'Sala').token);
    const st = await operator.next((m) => m.type === 'state');
    expect(st.state.live).toBeNull();
    expect(st.state.recovery.slideId).toBe(slides[1]!.id);
    expect(st.recoverySlide.content.text).toBe('Slide 2'); // mostra o que seria retomado
    expect((await display.next((m) => m.type === 'state')).liveSlide).toBeNull();

    const blocked = operator.send({ type: 'live.next' });
    expect((await operator.next((m) => m.type === 'nack' && m.id === blocked)).code).toBe('recovery_pending');

    operator.send({ type: 'live.resume' });
    expect((await display.next((m) => m.liveSlide))?.liveSlide.content.text).toBe('Slide 2');
  });

  it('notas privadas persistem após reiniciar (problema #3)', async () => {
    const { service, slides } = await makeService();
    await api(`/api/slides/${slides[2]!.id}/note`, { method: 'PUT', body: json({ note: 'minha nota' }) });
    await srv.close();
    await boot(dir);
    const list = await (await api(`/api/services/${service.id}/slides`)).json() as Array<{ id: string; note: string }>;
    expect(list.find((s) => s.id === slides[2]!.id)!.note).toBe('minha nota');
  });
});

describe('operações destrutivas e media', () => {
  it('não permite apagar o culto que está no ar', async () => {
    const { service, slides } = await makeService();
    const c = await connect(op);
    c.send({ type: 'service.load', serviceId: service.id });
    c.send({ type: 'live.goto', slideId: slides[0]!.id });
    await c.next((m) => m.type === 'state' && m.state.live);
    // Com algo no ar o Safe Mode (423) responde antes da defesa em profundidade (409).
    expect((await api(`/api/services/${service.id}`, { method: 'DELETE' })).status).toBe(423);
  });

  it('media: guarda por hash, deduplica, recusa tipos falsos/SVG e serve só autenticado', async () => {
    const up = (body: Buffer) => fetch(srv.url + '/api/media', { method: 'POST', headers: { authorization: `Bearer ${op}`, 'content-type': 'application/octet-stream', 'x-filename': 'a.png' }, body: new Uint8Array(body) });
    const r1 = await up(PNG);
    expect(r1.status).toBe(201);
    const { hash } = await r1.json() as { hash: string };
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(((await (await up(PNG)).json()) as { hash: string }).hash).toBe(hash);
    expect((await api('/api/media')).status).toBe(200);
    expect(((await (await api('/api/media')).json()) as unknown[]).length).toBe(1);
    expect((await up(Buffer.from('<svg onload="alert(1)"/>'))).status).toBe(415);
    expect((await up(Buffer.from('MZ\x90\x00 executavel'))).status).toBe(415);
    expect((await fetch(`${srv.url}/media/${hash}`)).status).toBe(401);
    const got = await fetch(`${srv.url}/media/${hash}`, { headers: { authorization: `Bearer ${op}` } });
    expect(got.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await got.arrayBuffer()).equals(PNG)).toBe(true);
    const partial = await fetch(`${srv.url}/media/${hash}`, { headers: { authorization: `Bearer ${op}`, range: 'bytes=0-3' } });
    expect(partial.status).toBe(206);
    expect((await fetch(`${srv.url}/media/${'0'.repeat(64)}`, { headers: { authorization: `Bearer ${op}` } })).status).toBe(404);
    expect((await fetch(`${srv.url}/media/..%2F..%2Fetc%2Fpasswd`, { headers: { authorization: `Bearer ${op}` } })).status).toBe(400);
  });

  it('slide com URL externo como fundo é rejeitado (sem CDN em cultos)', async () => {
    const { service } = await makeService(1);
    const r = await api(`/api/services/${service.id}/slides`, { method: 'POST', body: json({ contents: [content('x', { backgroundMediaId: 'https://images.pexels.com/x.jpg' })] }) });
    expect(r.status).toBe(400);
  });

  it('reordenar com ids incompletos devolve 409 e não altera a ordem', async () => {
    const { service, slides } = await makeService();
    const bad = await api(`/api/services/${service.id}/order`, { method: 'PUT', body: json({ ids: [slides[0]!.id] }) });
    expect(bad.status).toBe(409);
    const ok = await api(`/api/services/${service.id}/order`, { method: 'PUT', body: json({ ids: [slides[2]!.id, slides[0]!.id, slides[1]!.id] }) });
    expect(ok.status).toBe(200);
  });
});

describe('Ready Check (servidor)', () => {
  const ready = async (id: string, deep = false) => (await (await api(`/api/services/${id}/ready${deep ? '?deep=1' : ''}`)).json()) as { status: string; deep: boolean; items: Array<{ code: string; severity: string; slideIds?: string[] }> };
  const upload = async () => {
    const r = await fetch(srv.url + '/api/media', { method: 'POST', headers: { authorization: `Bearer ${op}`, 'content-type': 'application/octet-stream', 'x-filename': 'f.png' }, body: new Uint8Array(PNG) });
    return ((await r.json()) as { hash: string }).hash;
  };

  it('sem Display ligado é crítico; com Display ligado fica pronto', async () => {
    const { service } = await makeService();
    let r = await ready(service.id);
    expect(r.status).toBe('critical');
    expect(r.items.some((i) => i.code === 'no_display' && i.severity === 'critical')).toBe(true);
    const d = await connect(srv.issueDevice('display', 'Sala').token);
    await d.next((m) => m.type === 'state');
    r = await ready(service.id);
    expect(r.status).toBe('ready');
    expect(r.items.map((i) => i.code)).toEqual(expect.arrayContaining(['slides_ok', 'db_ok', 'disk_ok', 'display_ok']));
  });

  it('deteta media em falta no disco, e corrompida só na verificação profunda ou por tamanho', async () => {
    const { service } = await makeService(2);
    const hash = await upload();
    const slides = (await (await api(`/api/services/${service.id}/slides`)).json()) as Array<{ id: string; content: any }>;
    await api(`/api/slides/${slides[0]!.id}`, { method: 'PATCH', body: json({ content: { ...slides[0]!.content, backgroundMediaId: hash, backgroundKind: 'image' } }) });
    await srv.live.execute('operator', { type: 'service.load', serviceId: service.id });
    const d = await connect(srv.issueDevice('display', 'Sala').token); await d.next((m) => m.type === 'state');

    expect((await ready(service.id)).items.some((i) => i.code === 'media_ok')).toBe(true);
    const { writeFileSync, rmSync: rm } = await import('node:fs');
    const file = srv.media.pathFor(hash);
    writeFileSync(file, Buffer.concat([PNG.subarray(0, PNG.length - 1), Buffer.from([0x00])])); // mesmo tamanho, conteúdo alterado
    expect((await ready(service.id)).items.some((i) => i.code === 'media_ok')).toBe(true);        // rápido não vê
    const deep = await ready(service.id, true);
    expect(deep.items.find((i) => i.code === 'media_corrupt')?.slideIds).toEqual([slides[0]!.id]);
    expect(deep.status).toBe('critical');

    rm(file);
    const miss = await ready(service.id);
    expect(miss.items.find((i) => i.code === 'media_missing')?.slideIds).toEqual([slides[0]!.id]);
  });

  it('só o operador local acede; culto inexistente dá 404', async () => {
    const { service } = await makeService(1);
    const remote = srv.issueDevice('remote', 'Tel').token;
    expect((await api(`/api/services/${service.id}/ready`, { token: remote })).status).toBe(403);
    expect((await api('/api/services/nao-existe/ready')).status).toBe(404);
  });
});

describe('Safe Mode (servidor)', () => {
  const safe = async () => (await (await api('/api/safe')).json()) as { manual: boolean; onAir: boolean; active: boolean; reason: string | null };
  const setManual = (manual: boolean) => api('/api/safe', { method: 'PUT', body: json({ manual }) });
  afterEach(async () => { await setManual(false); await srv.live.execute('operator', { type: 'live.stop' }); });

  it('começa inativo; manual ativa-o e persiste na base de dados', async () => {
    expect((await safe()).active).toBe(false);
    expect((await setManual(true)).status).toBe(200);
    expect(await safe()).toMatchObject({ manual: true, active: true, reason: 'manual' });
    expect(srv.db.getSetting('safe.manual', false)).toBe(true);
  });

  it('bloqueia apagar culto, slide e item da biblioteca (423) e deixa editar e pré-visualizar', async () => {
    const { service, slides } = await makeService();
    const lib = (await (await api('/api/library', { method: 'POST', body: json({ kind: 'song', title: 'M', contents: [content('x')] }) })).json()) as { id: string };
    await setManual(true);
    for (const path of [`/api/services/${service.id}`, `/api/slides/${slides[0]!.id}`, `/api/library/${lib.id}`]) {
      const r = await api(path, { method: 'DELETE' });
      expect(r.status, path).toBe(423);
      expect(await r.json()).toEqual({ error: 'safe_mode', reason: 'manual' });
    }
    // continua possível preparar: editar slide, criar culto, mudar a ordem
    expect((await api(`/api/slides/${slides[0]!.id}`, { method: 'PATCH', body: json({ content: content('editado') }) })).status).toBe(200);
    expect((await api('/api/services', { method: 'POST', body: json({ name: 'Novo' }) })).status).toBe(201);
    // e nada foi apagado
    expect(((await (await api(`/api/services/${service.id}/slides`)).json()) as unknown[]).length).toBe(3);
    await setManual(false);
    expect((await api(`/api/slides/${slides[1]!.id}`, { method: 'DELETE' })).status).toBe(204);
  });

  it('bloqueia definições, exceto margem e posição da janela', async () => {
    await setManual(true);
    const put = (key: string, value: unknown) => api(`/api/settings/${key}`, { method: 'PUT', body: json({ value }) });
    expect((await put('locale', 'en')).status).toBe(423);
    expect((await put('remote.sessionHours', 2)).status).toBe(423);
    expect((await put('display.safeMargin', 3)).status).toBe(200);
    expect((await put('app.windowBounds', { x: 1, y: 1, width: 900, height: 700 })).status).toBe(200);
  });

  it('conteúdo no ar ativa o Safe Mode sem ninguém o ligar; limpar o ecrã liberta-o', async () => {
    const { service, slides } = await makeService();
    await srv.live.execute('operator', { type: 'service.load', serviceId: service.id });
    await srv.live.execute('operator', { type: 'live.goto', slideId: slides[0]!.id });
    expect(await safe()).toMatchObject({ manual: false, onAir: true, active: true, reason: 'on_air' });
    expect((await api(`/api/slides/${slides[2]!.id}`, { method: 'DELETE' })).status).toBe(423);
    await srv.live.execute('operator', { type: 'live.stop' });
    expect((await safe()).active).toBe(false);
    expect((await api(`/api/slides/${slides[2]!.id}`, { method: 'DELETE' })).status).toBe(204);
  });

  it('revogar um dispositivo continua permitido (medida de segurança)', async () => {
    await setManual(true);
    const { device } = srv.issueDevice('remote', 'Tel indevido');
    expect((await api(`/api/devices/${device.id}`, { method: 'DELETE' })).status).toBe(204);
  });

  it('desligar o Remote é bloqueado; ligar não', async () => {
    const on = () => api('/api/remote/enable', { method: 'POST', body: json({ enabled: true }) });
    const off = () => api('/api/remote/enable', { method: 'POST', body: json({ enabled: false }) });
    expect((await on()).status).toBe(200);
    await setManual(true);
    expect((await off()).status).toBe(423);
    expect(srv.lan.enabled).toBe(true);
    expect((await on()).status).toBe(200);
    await setManual(false);
    expect((await off()).status).toBe(200);
    expect(srv.lan.enabled).toBe(false);
  });

  it('o telemóvel não vê nem altera o Safe Mode', async () => {
    const t = srv.issueDevice('remote', 'Tel').token;
    expect((await api('/api/safe', { token: t })).status).toBe(403);
    expect((await api('/api/safe', { method: 'PUT', token: t, body: json({ manual: true }) })).status).toBe(403);
    expect((await safe()).manual).toBe(false);
  });
});

describe('Quick Find (servidor)', () => {
  type R = { id: string; kind: string; title: string; snippet: string | null; context: string | null; serviceId?: string; slideId?: string; libraryId?: string; hash?: string };
  const find = async (q: string, token?: string) => { const r = await api(`/api/search?q=${encodeURIComponent(q)}`, token === undefined ? {} : { token }); return { status: r.status, body: (await r.json()) as R[] }; };

  it('acha slides do culto por texto, sem acentos, com o nome do culto e o excerto', async () => {
    const s = (await (await api('/api/services', { method: 'POST', body: json({ name: 'Culto da Páscoa' }) })).json()) as { id: string };
    await api(`/api/services/${s.id}/slides`, { method: 'POST', body: json({ contents: [content('Ressurreição\nCristo vive para sempre'), content('Outra coisa')] }) });
    const { body } = await find('ressurreicao');
    const hit = body.find((r) => r.kind === 'slide' && r.context === 'Culto da Páscoa');
    expect(hit?.slideId).toBeTruthy();
    expect(hit?.serviceId).toBe(s.id);
    const frag = await find('cristo vive');
    expect(frag.body.find((r) => r.kind === 'slide')?.snippet ?? frag.body.find((r) => r.kind === 'slide')?.title).toContain('Cristo vive');
  });

  it('acha culto por nome, itens da biblioteca por título e por letra, e multimédia por nome', async () => {
    await api('/api/services', { method: 'POST', body: json({ name: 'Vigília de Natal' }) });
    await api('/api/library', { method: 'POST', body: json({ kind: 'song', title: 'Noite Feliz', contents: [content('Noite feliz, noite santa')] }) });
    await api('/api/library', { method: 'POST', body: json({ kind: 'verse', title: 'Salmo 23', contents: [{ ...content('O Senhor é o meu pastor'), reference: 'Salmos 23:1' }] }) });
    await fetch(srv.url + '/api/media', { method: 'POST', headers: { authorization: `Bearer ${op}`, 'content-type': 'application/octet-stream', 'x-filename': encodeURIComponent('fundo-natal.png') }, body: new Uint8Array(PNG) });
    expect((await find('vigilia')).body.some((r) => r.kind === 'service')).toBe(true);
    const song = (await find('noite feliz')).body.find((r) => r.kind === 'song');
    expect(song?.libraryId).toBeTruthy();
    const verse = (await find('pastor')).body.find((r) => r.kind === 'verse');
    expect(verse?.title).toBe('Salmo 23');
    expect(verse?.snippet).toContain('pastor');
    expect((await find('fundo natal')).body.find((r) => r.kind === 'media')?.hash).toBeTruthy();
  });

  it('consulta vazia não devolve nada; sem resultados devolve lista vazia', async () => {
    expect((await find('')).body).toEqual([]);
    expect((await find('zzzxxxqqq')).body).toEqual([]);
  });

  it('só o operador local pesquisa (telemóvel 403, sem token 401); notas privadas nunca entram', async () => {
    const { service, slides } = await makeService(1);
    await api(`/api/slides/${slides[0]!.id}/note`, { method: 'PUT', body: json({ note: 'segredo-do-pastor' }) });
    expect((await find('segredo-do-pastor')).body).toEqual([]);
    expect((await find('Slide', srv.issueDevice('remote', 'Tel').token)).status).toBe(403);
    expect((await find('Slide', '')).status).toBe(401);
    expect(service.id).toBeTruthy();
  });

  it('responde depressa com milhares de slides (referência desta máquina, não garantia)', async () => {
    const s = (await (await api('/api/services', { method: 'POST', body: json({ name: 'Grande' }) })).json()) as { id: string };
    for (let k = 0; k < 10; k++) {
      await api(`/api/services/${s.id}/slides`, { method: 'POST', body: json({ contents: Array.from({ length: 200 }, (_, i) => content(`Louvor ${k}-${i}\nlinha de exemplo número ${i} da pesquisa`)) }) });
    }
    const t0 = performance.now();
    const { body } = await find('louvor 7-150');
    const ms = performance.now() - t0;
    expect(body.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(500);
  });
});

describe('Beamly Flow (servidor)', () => {
  type M = { id: string; serviceId: string; title: string; state: string; notes: string; plannedSeconds: number; position: number };
  const mkMoment = async (serviceId: string, body: Record<string, unknown>) => (await (await api(`/api/services/${serviceId}/moments`, { method: 'POST', body: json(body) })).json()) as M;
  const moments = async (serviceId: string) => (await (await api(`/api/services/${serviceId}/moments`)).json()) as M[];
  const slidesOf = async (serviceId: string) => (await (await api(`/api/services/${serviceId}/slides`)).json()) as Array<{ id: string; momentId: string | null; content: { text: string } }>;
  afterEach(async () => { await api('/api/safe', { method: 'PUT', body: json({ manual: false }) }); await srv.live.execute('operator', { type: 'live.stop' }); });

  it('cria, valida, edita parcialmente e ordena momentos', async () => {
    const { service } = await makeService(1);
    const a = await mkMoment(service.id, { kind: 'welcome', title: 'Boas-vindas', plannedSeconds: 300 });
    const b = await mkMoment(service.id, { kind: 'sermon', title: 'Pregação', notes: 'privado', responsible: 'Pr. João' });
    expect((await api(`/api/services/${service.id}/moments`, { method: 'POST', body: json({ kind: 'nada', title: 'x' }) })).status).toBe(400);
    expect((await api(`/api/services/${service.id}/moments`, { method: 'POST', body: json({ kind: 'custom', title: '  ' }) })).status).toBe(400);
    expect((await api('/api/services/nao-existe/moments', { method: 'POST', body: json({ kind: 'custom', title: 'x' }) })).status).toBe(404);
    // patch parcial não repõe campos
    const r = await api(`/api/moments/${b.id}`, { method: 'PATCH', body: json({ state: 'prepared' }) });
    expect(((await r.json()) as M)).toMatchObject({ state: 'prepared', notes: 'privado', title: 'Pregação' });
    expect((await api(`/api/moments/${b.id}`, { method: 'PATCH', body: json({ state: 'voando' }) })).status).toBe(400);
    expect((await api('/api/moments/nao-existe', { method: 'PATCH', body: json({ title: 'x' }) })).status).toBe(404);
    expect((await api(`/api/services/${service.id}/moments/order`, { method: 'PUT', body: json({ ids: [b.id, a.id] }) })).status).toBe(204);
    expect((await moments(service.id)).map((m) => m.title)).toEqual(['Pregação', 'Boas-vindas']);
    expect((await api(`/api/services/${service.id}/moments/order`, { method: 'PUT', body: json({ ids: [a.id] }) })).status).toBe(400);
  });

  it('atribuir slides agrupa-os; a ordem dos momentos arrasta os slides', async () => {
    const { service, slides } = await makeService(4);
    const a = await mkMoment(service.id, { kind: 'worship', title: 'Louvor' });
    const b = await mkMoment(service.id, { kind: 'sermon', title: 'Pregação' });
    await api('/api/slides/assign', { method: 'PUT', body: json({ momentId: b.id, slideIds: [slides[0]!.id] }) });
    await api('/api/slides/assign', { method: 'PUT', body: json({ momentId: a.id, slideIds: [slides[2]!.id, slides[3]!.id] }) });
    expect((await slidesOf(service.id)).map((s) => s.content.text)).toEqual(['Slide 3', 'Slide 4', 'Slide 1', 'Slide 2']);
    await api(`/api/services/${service.id}/moments/order`, { method: 'PUT', body: json({ ids: [b.id, a.id] }) });
    expect((await slidesOf(service.id)).map((s) => s.content.text)).toEqual(['Slide 1', 'Slide 3', 'Slide 4', 'Slide 2']);
    expect((await api('/api/slides/assign', { method: 'PUT', body: json({ momentId: 'nao-existe', slideIds: [slides[0]!.id] }) })).status).toBe(400);
  });

  it('as notas dos momentos são privadas: o telemóvel e o Display nunca as recebem', async () => {
    const { service, slides } = await makeService(2);
    const m = await mkMoment(service.id, { kind: 'sermon', title: 'Pregação', notes: 'segredo-do-momento' });
    await api('/api/slides/assign', { method: 'PUT', body: json({ momentId: m.id, slideIds: [slides[0]!.id] }) });
    const remote = srv.issueDevice('remote', 'Tel').token;
    expect((await api(`/api/services/${service.id}/moments`, { token: remote })).status).toBe(403);
    expect((await api('/api/slides/assign', { method: 'PUT', token: remote, body: json({ momentId: null, slideIds: [slides[0]!.id] }) })).status).toBe(403);
    expect((await api(`/api/moments/${m.id}`, { method: 'PATCH', token: remote, body: json({ title: 'x' }) })).status).toBe(403);
    const txt = await (await api(`/api/services/${service.id}/slides`, { token: remote })).text();
    expect(txt).not.toContain('segredo-do-momento');
    // WebSocket do Display: nada de notas de momentos
    const d = await connect(srv.issueDevice('display', 'Sala').token);
    await srv.live.execute('operator', { type: 'service.load', serviceId: service.id });
    await srv.live.execute('operator', { type: 'live.goto', slideId: slides[0]!.id });
    const msg = await d.next((x) => x.type === 'state' && !!x.state.live);
    expect(JSON.stringify(msg)).not.toContain('segredo-do-momento');
  });

  it('apagar um momento deixa os slides sem momento; em Safe Mode é bloqueado (423) e nada se perde', async () => {
    const { service, slides } = await makeService(2);
    const m = await mkMoment(service.id, { kind: 'prayer', title: 'Oração' });
    await api('/api/slides/assign', { method: 'PUT', body: json({ momentId: m.id, slideIds: [slides[0]!.id] }) });
    await api('/api/safe', { method: 'PUT', body: json({ manual: true }) });
    const blocked = await api(`/api/moments/${m.id}`, { method: 'DELETE' });
    expect(blocked.status).toBe(423);
    expect((await moments(service.id)).length).toBe(1);
    await api('/api/safe', { method: 'PUT', body: json({ manual: false }) });
    expect((await api(`/api/moments/${m.id}`, { method: 'DELETE' })).status).toBe(204);
    expect(await moments(service.id)).toEqual([]);
    const ss = await slidesOf(service.id);
    expect(ss).toHaveLength(2);
    expect(ss.every((s) => s.momentId === null)).toBe(true);
    expect((await api(`/api/moments/${m.id}`, { method: 'DELETE' })).status).toBe(404);
  });

  it('passar de um momento para outro conclui o anterior; ignorado e mesmo momento não mudam', async () => {
    const { service, slides } = await makeService(4);
    const a = await mkMoment(service.id, { kind: 'worship', title: 'Louvor' });
    const b = await mkMoment(service.id, { kind: 'sermon', title: 'Pregação' });
    const c = await mkMoment(service.id, { kind: 'closing', title: 'Encerramento' });
    await api('/api/slides/assign', { method: 'PUT', body: json({ momentId: a.id, slideIds: [slides[0]!.id, slides[1]!.id] }) });
    await api('/api/slides/assign', { method: 'PUT', body: json({ momentId: b.id, slideIds: [slides[2]!.id] }) });
    await api('/api/slides/assign', { method: 'PUT', body: json({ momentId: c.id, slideIds: [slides[3]!.id] }) });
    await api(`/api/moments/${b.id}`, { method: 'PATCH', body: json({ state: 'skipped' }) });
    const st = async () => Object.fromEntries((await moments(service.id)).map((m) => [m.title, m.state]));
    await srv.live.execute('operator', { type: 'service.load', serviceId: service.id });
    await srv.live.execute('operator', { type: 'live.goto', slideId: slides[0]!.id });
    await srv.live.execute('operator', { type: 'live.next' }); // ainda no Louvor
    expect(await st()).toEqual({ Louvor: 'pending', Pregação: 'skipped', Encerramento: 'pending' });
    await srv.live.execute('operator', { type: 'live.next' }); // → Pregação (ignorado): conclui o Louvor
    expect(await st()).toEqual({ Louvor: 'done', Pregação: 'skipped', Encerramento: 'pending' });
    await srv.live.execute('operator', { type: 'live.next' }); // → Encerramento: Pregação continua ignorada
    expect((await st()).Pregação).toBe('skipped');
    await srv.live.execute('operator', { type: 'live.goto', slideId: slides[0]!.id }); // volta atrás: não reabre o Louvor, conclui o Encerramento
    expect(await st()).toEqual({ Louvor: 'done', Pregação: 'skipped', Encerramento: 'done' });
  });

  it('duplicar o culto pela API copia momentos e notas privadas', async () => {
    const { service, slides } = await makeService(2);
    const m = await mkMoment(service.id, { kind: 'worship', title: 'Louvor', notes: 'tom G' });
    await api('/api/slides/assign', { method: 'PUT', body: json({ momentId: m.id, slideIds: [slides[1]!.id] }) });
    const copy = (await (await api(`/api/services/${service.id}/duplicate`, { method: 'POST', body: json({ name: 'Cópia' }) })).json()) as { id: string };
    const cm = await moments(copy.id);
    expect(cm).toHaveLength(1);
    expect(cm[0]).toMatchObject({ title: 'Louvor', notes: 'tom G', state: 'pending' });
    const cs = await (await api(`/api/services/${copy.id}/slides`)).json() as Array<{ momentId: string | null; note: string }>;
    expect(cs[0]!.momentId).toBe(cm[0]!.id);
    expect(cs.map((x) => x.note)).toContain('nota secreta 1'); // as notas privadas já não se perdem ao duplicar
  });
});

describe('Beamly Stage (servidor)', () => {
  const putStageNote = (id: string, note: string, token?: string) => api(`/api/slides/${id}/stage-note`, { method: 'PUT', token, body: json({ note }) });
  const sendMessage = (text: string | null, token?: string) => api('/api/stage/message', { method: 'PUT', token, body: json({ text }) });
  afterEach(async () => { await srv.live.execute('operator', { type: 'live.stop' }); srv.live.setStageMessage(null); });

  it('o palco recebe atual + próximo + momento + nota de palco, e acompanha cada mudança', async () => {
    const { service, slides } = await makeService(3);
    const m = (await (await api(`/api/services/${service.id}/moments`, { method: 'POST', body: json({ kind: 'worship', title: 'Louvor', responsible: 'Ana', plannedSeconds: 600 }) })).json()) as { id: string };
    const m2 = (await (await api(`/api/services/${service.id}/moments`, { method: 'POST', body: json({ kind: 'sermon', title: 'Pregação' }) })).json()) as { id: string };
    await api('/api/slides/assign', { method: 'PUT', body: json({ momentId: m.id, slideIds: [slides[0]!.id, slides[1]!.id] }) });
    await api('/api/slides/assign', { method: 'PUT', body: json({ momentId: m2.id, slideIds: [slides[2]!.id] }) });
    expect((await putStageNote(slides[0]!.id, 'Tom: G — entrar em 2')).status).toBe(200);
    const st = await connect(srv.issueDevice('stage', 'Palco').token);
    await srv.live.execute('operator', { type: 'service.load', serviceId: service.id });
    await srv.live.execute('operator', { type: 'live.goto', slideId: slides[0]!.id });
    const v = (await st.next((x) => x.type === 'stage' && x.view.current?.text === 'Slide 1')).view;
    expect(v).toMatchObject({
      current: { text: 'Slide 1' }, next: { text: 'Slide 2' }, blank: false, note: 'Tom: G — entrar em 2',
      moment: { title: 'Louvor', responsible: 'Ana', plannedSeconds: 600 }, nextMoment: { title: 'Pregação' }, message: null,
    });
    expect(v.moment.startedAt).toMatch(/^\d{4}-/);
    expect(Math.abs(Date.parse(v.serverTime) - Date.now())).toBeLessThan(5000);
    // ecrã preto no Display não esconde a letra dos músicos
    await srv.live.execute('operator', { type: 'live.blank' });
    expect((await st.next((x) => x.type === 'stage' && x.view.blank === true)).view.current.text).toBe('Slide 1');
    // editar a nota de palco atualiza o palco sem tocar no estado ao vivo
    await putStageNote(slides[0]!.id, 'Tom: A');
    expect((await st.next((x) => x.type === 'stage' && x.view.note === 'Tom: A')).view.note).toBe('Tom: A');
    // passar de momento: o relógio do momento novo começa
    await srv.live.execute('operator', { type: 'live.goto', slideId: slides[2]!.id });
    const v2 = (await st.next((x) => x.type === 'stage' && x.view.moment?.title === 'Pregação')).view;
    expect(v2.moment.startedAt).toMatch(/^\d{4}-/);
    expect(v2.next).toBeNull();
    st.ws.close();
  });

  it('relógio do momento: slide sem momento e volta não reinicia; passar por outro momento e voltar reinicia', async () => {
    const { service, slides } = await makeService(4);
    const mk = async (kind: string, title: string) => (await (await api(`/api/services/${service.id}/moments`, { method: 'POST', body: json({ kind, title }) })).json()) as { id: string };
    const a = await mk('worship', 'Louvor'); const b = await mk('sermon', 'Pregação');
    await api('/api/slides/assign', { method: 'PUT', body: json({ momentId: a.id, slideIds: [slides[0]!.id] }) });
    await api('/api/slides/assign', { method: 'PUT', body: json({ momentId: b.id, slideIds: [slides[1]!.id] }) });
    const wait = (ms: number) => new Promise((res) => setTimeout(res, ms));
    await srv.live.execute('operator', { type: 'service.load', serviceId: service.id });
    await srv.live.execute('operator', { type: 'live.goto', slideId: slides[0]!.id });
    const t1 = srv.live.buildStage().moment!.startedAt!;
    await wait(25);
    await srv.live.execute('operator', { type: 'live.goto', slideId: slides[3]!.id }); // sem momento
    expect(srv.live.buildStage().moment).toBeNull();
    await srv.live.execute('operator', { type: 'live.goto', slideId: slides[0]!.id });
    expect(srv.live.buildStage().moment!.startedAt).toBe(t1);
    await srv.live.execute('operator', { type: 'live.goto', slideId: slides[1]!.id }); // outro momento
    await wait(25);
    await srv.live.execute('operator', { type: 'live.goto', slideId: slides[0]!.id });
    expect(Date.parse(srv.live.buildStage().moment!.startedAt!)).toBeGreaterThan(Date.parse(t1));
  });

  it('mensagem silenciosa: chega ao palco, nunca ao Display nem ao telemóvel; limpar funciona', async () => {
    const { service, slides } = await makeService(2);
    const st = await connect(srv.issueDevice('stage', 'Palco').token);
    const dp = await connect(srv.issueDevice('display', 'Sala').token);
    const rm = await connect(srv.issueDevice('remote', 'Tel').token);
    await srv.live.execute('operator', { type: 'service.load', serviceId: service.id });
    await srv.live.execute('operator', { type: 'live.goto', slideId: slides[0]!.id });
    const r = await sendMessage('  Encurtar o último refrão  ');
    expect(r.status).toBe(200);
    const got = await st.next((x) => x.type === 'stage' && x.view.message?.text === 'Encurtar o último refrão');
    expect(got.view.message.id).toBeTruthy();
    await new Promise((res) => setTimeout(res, 150));
    for (const c of [dp, rm]) {
      expect(JSON.stringify(c.msgs)).not.toContain('Encurtar');
      expect(c.msgs.some((m) => m.type === 'stage')).toBe(false);
    }
    const before = st.msgs.length;
    expect((await sendMessage(null)).status).toBe(200);
    await new Promise((res) => setTimeout(res, 150));
    const after = st.msgs.slice(before).filter((m) => m.type === 'stage');
    expect(after.length).toBeGreaterThan(0);
    expect(after.at(-1).view.message).toBeNull();
    expect(srv.live.currentStageMessage).toBeNull();
    expect((await sendMessage('x'.repeat(241))).status).toBe(400);
    [st, dp, rm].forEach((c) => c.ws.close());
  });

  it('a nota de palco nunca chega ao Display; o telemóvel também não a recebe', async () => {
    const { service, slides } = await makeService(2);
    await putStageNote(slides[0]!.id, 'SEGREDO-DE-PALCO');
    await api(`/api/slides/${slides[0]!.id}/note`, { method: 'PUT', body: json({ note: 'privada-do-operador' }) });
    const remoteTok = srv.issueDevice('remote', 'Tel').token;
    const dp = await connect(srv.issueDevice('display', 'Sala').token);
    const rm = await connect(remoteTok);
    await srv.live.execute('operator', { type: 'service.load', serviceId: service.id });
    await srv.live.execute('operator', { type: 'preview.select', slideId: slides[0]!.id });
    await srv.live.execute('operator', { type: 'live.goto', slideId: slides[0]!.id });
    await dp.next((x) => x.type === 'state' && !!x.state.live);
    await rm.next((x) => x.type === 'state' && !!x.state.live);
    await new Promise((res) => setTimeout(res, 150));
    for (const c of [dp, rm]) {
      const all = JSON.stringify(c.msgs);
      expect(all).not.toContain('SEGREDO-DE-PALCO');
      expect(all).not.toContain('privada-do-operador');
    }
    const list = await (await api(`/api/services/${service.id}/slides`, { token: remoteTok })).text();
    expect(list).not.toContain('SEGREDO-DE-PALCO');
    [dp, rm].forEach((c) => c.ws.close());
  });

  it('o palco só lê: comandos são recusados e as rotas de edição dão 403; telemóvel não envia mensagens de palco', async () => {
    const { service, slides } = await makeService(2);
    const stTok = srv.issueDevice('stage', 'Palco').token;
    const rmTok = srv.issueDevice('remote', 'Tel').token;
    const st = await connect(stTok);
    const id = st.send({ type: 'live.goto', slideId: slides[0]!.id });
    const nack = await st.next((x) => x.type === 'nack' && x.id === id);
    expect(nack).toMatchObject({ code: 'forbidden' });
    expect(srv.live.current.live).toBeNull();
    for (const token of [stTok, rmTok]) {
      expect((await putStageNote(slides[0]!.id, 'x', token)).status).toBe(403);
      expect((await sendMessage('x', token)).status).toBe(403);
    }
    expect((await putStageNote('nao-existe', 'x')).status).toBe(404);
    expect((await putStageNote(slides[0]!.id, 'y'.repeat(2001))).status).toBe(400);
    void service; st.ws.close();
  });

  it('Safe Mode não bloqueia mensagens nem notas de palco (são seguras durante o culto)', async () => {
    const { slides } = await makeService(1);
    await api('/api/safe', { method: 'PUT', body: json({ manual: true }) });
    expect((await sendMessage('Atenção')).status).toBe(200);
    expect((await putStageNote(slides[0]!.id, 'ok')).status).toBe(200);
    await api('/api/safe', { method: 'PUT', body: json({ manual: false }) });
  });

  it('duas mensagens seguidas têm ids diferentes (o palco sabe que há uma nova)', async () => {
    await sendMessage('um'); const a = srv.live.currentStageMessage!.id;
    await sendMessage('um'); const b = srv.live.currentStageMessage!.id;
    expect(a).not.toBe(b);
  });
});

describe('Bíblia (servidor)', () => {
  const file = (books: Record<string, unknown>, extra: Record<string, unknown> = {}) => JSON.stringify({ format: 'beamly-bible-1', name: 'Bíblia de Teste', abbreviation: 'BTE', language: 'pt', books, ...extra });
  const PT = file({
    43: { 3: { 16: 'Porque Deus amou o mundo de tal maneira que deu o seu Filho unigénito', 17: 'Pois Deus enviou o seu Filho ao mundo', 18: 'Quem nele crê não é condenado' }, 1: { 1: 'No princípio era o Verbo' } },
    1: { 1: { 1: 'No princípio criou Deus os céus e a terra' } },
    19: { 23: Object.fromEntries(Array.from({ length: 6 }, (_, i) => [i + 1, `O Senhor é o meu pastor, versículo número ${i + 1} com algum texto para ocupar espaço`])) },
  });
  const EN = file({ 43: { 3: { 16: 'For God so loved the world', 17: 'For God did not send his Son' } } }, { name: 'Test Bible', abbreviation: 'TBE', language: 'en' });
  const inspect = async (content: string, token?: string) => api('/api/bible/inspect', { method: 'POST', token, body: json({ content }) });
  const doImport = async (content: string, extra: Record<string, unknown> = {}) => {
    const i = (await (await inspect(content)).json()) as { token: string; meta: { name: string; abbreviation: string; language: string } };
    const r = await api('/api/bible/import', { method: 'POST', body: json({ token: i.token, name: i.meta.name, abbreviation: i.meta.abbreviation, language: i.meta.language, license: 'public-domain', declared: true, ...extra }) });
    return { r, i };
  };
  const install = async () => { await doImport(PT); await doImport(EN); };
  afterEach(async () => { await api('/api/safe', { method: 'PUT', body: json({ manual: false }) }); await srv.live.execute('operator', { type: 'live.stop' }); });

  it('analisar devolve metadados e contagens sem instalar nada; instalar exige declaração de licença', async () => {
    const r = await inspect(PT);
    expect(r.status).toBe(200);
    const i = (await r.json()) as { token: string; format: string; verseCount: number; books: number[]; suggestedId: string; meta: Record<string, string> };
    expect(i).toMatchObject({ format: 'beamly-json', verseCount: 11, books: [1, 19, 43], suggestedId: 'bte-pt', meta: { name: 'Bíblia de Teste', abbreviation: 'BTE', language: 'pt' } });
    expect(srv.db.listBibles()).toEqual([]); // analisar não instala
    const body = { token: i.token, name: 'Bíblia de Teste', abbreviation: 'BTE', language: 'pt', license: 'public-domain' };
    expect((await api('/api/bible/import', { method: 'POST', body: json(body) })).status).toBe(400);                         // sem declaração
    expect(await (await api('/api/bible/import', { method: 'POST', body: json({ ...body, declared: false }) })).json()).toEqual({ error: 'declaration_required' });
    expect((await api('/api/bible/import', { method: 'POST', body: json({ ...body, declared: true, license: 'pirata' }) })).status).toBe(400); // licença inválida
    expect(srv.db.listBibles()).toEqual([]);
    const ok = await api('/api/bible/import', { method: 'POST', body: json({ ...body, declared: true, license: 'user-licensed', licenseNote: 'Licença da minha igreja' }) });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ id: 'bte-pt', verseCount: 11, license: 'user-licensed', licenseNote: 'Licença da minha igreja' });
    // o mesmo token não serve duas vezes
    expect((await api('/api/bible/import', { method: 'POST', body: json({ ...body, declared: true }) })).status).toBe(410);
  });

  it('ficheiros inválidos dão erros claros; token desconhecido dá 410; reinstalar exige replace', async () => {
    expect(await (await inspect('lixo')).json()).toMatchObject({ error: 'import_failed', code: 'unknown_format' });
    expect(await (await inspect('{nope')).json()).toMatchObject({ code: 'bad_json' });
    expect(await (await inspect('')).json()).toMatchObject({ code: 'empty' });
    expect((await api('/api/bible/inspect', { method: 'POST', body: json({}) })).status).toBe(400);
    const fake = { token: randomUUID(), name: 'x', abbreviation: 'X', language: 'pt', license: 'open', declared: true };
    expect((await api('/api/bible/import', { method: 'POST', body: json(fake) })).status).toBe(410);
    expect((await doImport(PT)).r.status).toBe(200);
    expect((await doImport(PT)).r.status).toBe(409);
    expect((await doImport(PT, { replace: true })).r.status).toBe(200);
    expect(srv.db.listBibles()).toHaveLength(1);
  });

  it('aceita ficheiros grandes (mais de 1 MB) e Zefania XML', async () => {
    const big: Record<string, Record<string, string>> = { 1: {} };
    for (let v = 1; v <= 60; v++) big[1]![v] = 'palavra '.repeat(400).trim();
    const chapters: Record<string, unknown> = {};
    for (let c = 1; c <= 12; c++) chapters[c] = big[1];
    const content = file({ 1: chapters });
    expect(content.length).toBeGreaterThan(1024 * 1024);
    const r = await inspect(content);
    expect(r.status).toBe(200);
    expect(((await r.json()) as { verseCount: number }).verseCount).toBe(720);
    const xml = `<XMLBIBLE biblename="Z"><INFORMATION><title>Zef</title><identifier>ZEF</identifier><language>por</language></INFORMATION><BIBLEBOOK bnumber="43"><CHAPTER cnumber="3"><VERS vnumber="16">Texto &amp; mais</VERS></CHAPTER></BIBLEBOOK></XMLBIBLE>`;
    const z = (await (await inspect(xml)).json()) as { format: string; meta: { abbreviation: string } };
    expect(z).toMatchObject({ format: 'zefania', meta: { abbreviation: 'ZEF' } });
  });

  it('consulta por referência (várias traduções) e erros descritivos', async () => {
    await install();
    const r = await api('/api/bible/lookup?ref=' + encodeURIComponent('Jo 3:16-17') + '&t=bte-pt,tbe-en');
    expect(r.status).toBe(200);
    const j = (await r.json()) as { label: string; book: number; translations: Array<{ id: string; abbreviation: string; verses: Array<{ verse: number; text: string }> }> };
    expect(j).toMatchObject({ label: 'João 3:16–17', book: 43 });
    expect(j.translations.map((t) => [t.abbreviation, t.verses.map((v) => v.verse)])).toEqual([['BTE', [16, 17]], ['TBE', [16, 17]]]);
    const bad = await api('/api/bible/lookup?ref=' + encodeURIComponent('xyz 3:16') + '&t=bte-pt');
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: 'bad_reference', reason: 'unknown_book' });
    expect(await (await api('/api/bible/lookup?ref=Jo&t=bte-pt')).json()).toMatchObject({ reason: 'incomplete', book: 43 });
    expect((await api('/api/bible/lookup?ref=Jo%203:16&t=nao-existe')).status).toBe(404);
    expect((await api('/api/bible/lookup?ref=Jo%203:16')).status).toBe(400);
    expect(((await (await api('/api/bible/lookup?ref=Jo%209:9&t=bte-pt')).json()) as { translations: Array<{ verses: unknown[] }> }).translations[0]!.verses).toEqual([]);
  });

  it('pesquisa por texto devolve a referência de cada versículo', async () => {
    await install();
    const r = (await (await api('/api/bible/search?q=' + encodeURIComponent('PRINCIPIO') + '&t=bte-pt')).json()) as Array<{ label: string; text: string }>;
    expect(r.map((x) => x.label).sort()).toEqual(['Gênesis 1:1', 'João 1:1'].sort().map((l) => l.replace('Gênesis', 'Génesis')));
    expect((await api('/api/bible/search?q=x&t=nao-existe')).status).toBe(404);
    expect((await api('/api/bible/search?t=bte-pt')).status).toBe(400);
  });

  it('versículos → slides: agrupa por tamanho, bilingue, fica em Preview e nunca vai ao ar', async () => {
    await install();
    const { service } = await makeService(1);
    await srv.live.execute('operator', { type: 'service.load', serviceId: service.id });
    const r = await api('/api/bible/to-slides', { method: 'POST', body: json({ serviceId: service.id, ref: 'Salmos 23', translations: ['bte-pt'], maxChars: 200 }) });
    expect(r.status).toBe(200);
    const j = (await r.json()) as { slides: Array<{ id: string; content: { kind: string; title: string; text: string; reference: string } }>; previewed: boolean; label: string };
    expect(j.label).toBe('Salmos 23');
    expect(j.slides.length).toBeGreaterThan(1);
    expect(j.slides.every((x) => x.content.kind === 'verse' && x.content.text.length <= 200 + 10 && x.content.reference.endsWith('· BTE'))).toBe(true);
    expect(j.slides[0]!.content.title).toBe('Salmos 23:1–2');
    expect(j.previewed).toBe(true);
    expect(srv.live.current.preview?.slideId).toBe(j.slides[0]!.id);
    expect(srv.live.current.live).toBeNull();                      // nunca vai ao ar sozinho
    expect(srv.db.listSlides(service.id)).toHaveLength(1 + j.slides.length);
    // bilingue: texto da 1.ª tradução + linha em branco + 2.ª
    const bi = (await (await api('/api/bible/to-slides', { method: 'POST', body: json({ serviceId: service.id, ref: 'João 3:16', translations: ['bte-pt', 'tbe-en'] }) })).json()) as typeof j;
    expect(bi.slides).toHaveLength(1);
    expect(bi.slides[0]!.content.text).toBe('Porque Deus amou o mundo de tal maneira que deu o seu Filho unigénito\n\nFor God so loved the world');
    expect(bi.slides[0]!.content.reference).toBe('João 3:16 · BTE · TBE');
  });

  it('projeção rápida (extra culto): mostra por cima do culto sem criar slides, passagens longas em blocos, pré-visualização sem projetar', async () => {
    await install();
    const { service, slides } = await makeService(2);
    await srv.live.execute('operator', { type: 'service.load', serviceId: service.id });
    await srv.live.execute('operator', { type: 'live.goto', slideId: slides[1]!.id });
    const before = srv.db.listSlides(service.id).length;

    // pré-visualização: devolve o conteúdo e NÃO projeta
    const dry = (await (await api('/api/bible/show', { method: 'POST', body: json({ ref: 'Jo 3:16', translations: ['bte-pt'], dryRun: true }) })).json()) as { content: { title: string; text: string }; chunks: number; first: { c: number; v: number } };
    expect(dry.content.title).toBe('João 3:16');
    expect(srv.live.current.overlay).toBeNull();

    const r = await api('/api/bible/show', { method: 'POST', body: json({ ref: 'Jo 3:16', translations: ['bte-pt'] }) });
    expect(r.status).toBe(200);
    expect(srv.live.current.overlay?.content.title).toBe('João 3:16');
    expect(srv.live.current.live?.slideId).toBe(slides[1]!.id);     // o programa fica onde estava
    expect(srv.db.listSlides(service.id)).toHaveLength(before);     // nada entrou no programa do culto

    // o Display recebe o extra como slide no ar; o Remote/Stage também
    const disp = srv.live.buildState('display');
    expect(disp.type === 'state' && disp.liveSlide?.content.title).toBe('João 3:16');
    expect(srv.live.buildStage().current?.title).toBe('João 3:16');

    // passagem longa → blocos; escolher o bloco 1
    const long = (await (await api('/api/bible/show', { method: 'POST', body: json({ ref: 'Salmos 23', translations: ['bte-pt'], maxChars: 200, chunk: 1 }) })).json()) as { chunks: number; index: number; content: { title: string } };
    expect(long.chunks).toBeGreaterThan(1);
    expect(long.index).toBe(1);

    // voltar ao culto
    srv.live.execute('operator', { type: 'overlay.clear' });
    const back = srv.live.buildState('display');
    expect(back.type === 'state' && back.liveSlide?.id).toBe(slides[1]!.id);

    // andar de versículo em versículo a partir do que está no ar
    const step = (book: number, c: number, v: number, dir: 'next' | 'prev') => api('/api/bible/show', { method: 'POST', body: json({ translations: ['bte-pt'], step: { book, c, v, dir }, dryRun: true }) });
    const nx = (await (await step(43, 3, 16, 'next')).json()) as { content: { title: string }; first: { c: number; v: number } };
    expect(nx.content.title).toBe('João 3:17');
    const pv = (await (await step(43, 3, 17, 'prev')).json()) as { content: { title: string } };
    expect(pv.content.title).toBe('João 3:16');
    expect((await step(43, 3, 200, 'next')).status).toBe(404);               // fim do que existe nesta tradução
    expect((await step(43, 1, 1, 'prev')).status).toBe(404);                  // antes do primeiro versículo
    expect((await api('/api/bible/show', { method: 'POST', body: json({ translations: ['bte-pt'] }) })).status).toBe(400); // sem ref nem step

    // erros
    const post = (b: Record<string, unknown>) => api('/api/bible/show', { method: 'POST', body: json({ ref: 'Jo 3:16', translations: ['bte-pt'], ...b }) });
    expect((await post({ ref: 'lixo' })).status).toBe(400);
    expect((await post({ translations: ['nao-existe'] })).status).toBe(404);
    expect((await post({ ref: 'Jo 9:9' })).status).toBe(404);
    expect((await post({ translations: [] })).status).toBe(400);
  });

  it('slides da Bíblia: validações (culto, momento, referência, tradução, versículos inexistentes)', async () => {
    await install();
    const { service } = await makeService(1);
    const post = (b: Record<string, unknown>) => api('/api/bible/to-slides', { method: 'POST', body: json({ serviceId: service.id, ref: 'Jo 3:16', translations: ['bte-pt'], ...b }) });
    expect((await post({ serviceId: 'nao-existe' })).status).toBe(404);
    expect((await post({ momentId: 'nao-existe' })).status).toBe(400);
    expect((await post({ ref: 'lixo' })).status).toBe(400);
    expect((await post({ translations: ['nao-existe'] })).status).toBe(404);
    expect((await post({ translations: [] })).status).toBe(400);
    expect((await post({ translations: ['a', 'b', 'c'] })).status).toBe(400);
    expect((await post({ ref: 'Jo 9:9' })).status).toBe(404);          // não há esses versículos nesta tradução
    expect(srv.db.listSlides(service.id)).toHaveLength(1);             // nada foi criado nos erros
    const m = (await (await api(`/api/services/${service.id}/moments`, { method: 'POST', body: json({ kind: 'sermon', title: 'Pregação' }) })).json()) as { id: string };
    const ok = (await (await post({ momentId: m.id })).json()) as { slides: Array<{ momentId: string | null }> };
    expect(ok.slides[0]!.momentId).toBe(m.id);
  });

  it('Safe Mode: importar e apagar ficam bloqueados (423); consultar e acrescentar slides continuam a funcionar', async () => {
    await install();
    const { service, slides } = await makeService(1);
    await api('/api/safe', { method: 'PUT', body: json({ manual: true }) });
    expect((await inspect(PT)).status).toBe(423);
    expect((await api('/api/bible/import', { method: 'POST', body: json({ token: randomUUID(), name: 'x', abbreviation: 'X', language: 'pt', license: 'open', declared: true }) })).status).toBe(423);
    expect((await api('/api/bible/translations/bte-pt', { method: 'DELETE' })).status).toBe(423);
    expect(srv.db.getBible('bte-pt')).not.toBeNull();
    expect((await api('/api/bible/lookup?ref=Jo%203:16&t=bte-pt')).status).toBe(200);
    expect((await api('/api/bible/to-slides', { method: 'POST', body: json({ serviceId: service.id, ref: 'Jo 3:16', translations: ['bte-pt'] }) })).status).toBe(200);
    // também com um slide no ar (Safe Mode automático): versículo espontâneo do pastor
    await api('/api/safe', { method: 'PUT', body: json({ manual: false }) });
    await srv.live.execute('operator', { type: 'service.load', serviceId: service.id });
    await srv.live.execute('operator', { type: 'live.goto', slideId: slides[0]!.id });
    expect((await api('/api/bible/to-slides', { method: 'POST', body: json({ serviceId: service.id, ref: 'Jo 3:17', translations: ['bte-pt'] }) })).status).toBe(200);
    expect(srv.live.current.live?.slideId).toBe(slides[0]!.id);       // o que está no ar não mudou
  });

  it('apagar uma tradução remove versículos e índice, mas nunca os slides já criados', async () => {
    await install();
    const { service } = await makeService(1);
    await api('/api/bible/to-slides', { method: 'POST', body: json({ serviceId: service.id, ref: 'Jo 3:16', translations: ['bte-pt'] }) });
    expect((await api('/api/bible/translations/bte-pt', { method: 'DELETE' })).status).toBe(204);
    expect((await api('/api/bible/translations/bte-pt', { method: 'DELETE' })).status).toBe(404);
    expect((await api('/api/bible/lookup?ref=Jo%203:16&t=bte-pt')).status).toBe(404);
    expect(srv.db.listSlides(service.id).some((s) => s.content.kind === 'verse')).toBe(true);
    expect(srv.db.listBibles().map((b) => b.id)).toEqual(['tbe-en']);
  });

  it('Quick Find: uma referência aparece em primeiro com o texto; sem traduções ou referência inválida, nada', async () => {
    expect(((await (await api('/api/search?q=' + encodeURIComponent('jo 3:16'))).json()) as unknown[]).length).toBe(0);
    await install();
    const hits = (await (await api('/api/search?q=' + encodeURIComponent('jo 3:16'))).json()) as Array<{ kind: string; title: string; snippet: string; bibleRef?: string; translationId?: string }>;
    expect(hits[0]).toMatchObject({ kind: 'bible', title: 'João 3:16', bibleRef: 'João 3:16', translationId: 'bte-pt' });
    expect(hits[0]!.snippet).toContain('Porque Deus amou');
    const range = (await (await api('/api/search?q=' + encodeURIComponent('jo 3:16-18'))).json()) as typeof hits;
    expect(range[0]!.snippet).toMatch(/\(\+2\)$/);
    const pref = (await (await api('/api/search?q=' + encodeURIComponent('jo 3:16') + '&bible=tbe-en')).json()) as typeof hits;
    expect(pref[0]).toMatchObject({ translationId: 'tbe-en' });
    expect(((await (await api('/api/search?q=' + encodeURIComponent('xyz 3:16'))).json()) as typeof hits).some((h) => h.kind === 'bible')).toBe(false);
    expect(((await (await api('/api/search?q=' + encodeURIComponent('jo 9:99'))).json()) as typeof hits).some((h) => h.kind === 'bible')).toBe(false);
  });

  it('só o operador local: telemóvel, palco e Display recebem 403; nada disto está na lista da rede', async () => {
    await install();
    const paths: Array<[string, string]> = [['GET', '/api/bible/translations'], ['GET', '/api/bible/lookup?ref=Jo%203:16&t=bte-pt'], ['GET', '/api/bible/search?q=deus&t=bte-pt'],
      ['POST', '/api/bible/inspect'], ['POST', '/api/bible/import'], ['POST', '/api/bible/to-slides'], ['DELETE', '/api/bible/translations/bte-pt']];
    for (const role of ['remote', 'stage', 'display', 'viewer'] as const) {
      const token = srv.issueDevice(role, 'x').token;
      for (const [m, p] of paths) {
        const r = await api(p, { method: m, token, ...(m === 'GET' || m === 'DELETE' ? {} : { body: json({}) }) });
        expect(r.status, `${role} ${m} ${p}`).toBe(403);
      }
    }
    expect((await fetch(srv.url + '/api/bible/translations')).status).toBe(401);
    for (const [m, p] of paths) expect(isLanAllowedRoute(m, p.split('?')[0]!), `${m} ${p}`).toBe(false);
  });

  it('texto bíblico malicioso é guardado como texto simples (sem etiquetas)', async () => {
    const evil = file({ 43: { 3: { 16: '<img src=x onerror=alert(1)>Porque <script>alert(2)</script>Deus amou' } } });
    await doImport(evil);
    const v = (await (await api('/api/bible/lookup?ref=Jo%203:16&t=bte-pt')).json()) as { translations: Array<{ verses: Array<{ text: string }> }> };
    const text = v.translations[0]!.verses[0]!.text;
    expect(text).not.toMatch(/[<>]/);
    expect(text).toContain('Deus amou');
  });
});

describe('Biblioteca musical (servidor)', () => {
  const sec = (id: string, kind: string, label: string, text: string) => ({ id, kind, label, text });
  type SongRes = { song: { id: string; title: string; useCount: number; favorite: boolean; arrangements: Array<{ id: string }> }; duplicates: string[] };
  const create = async (body: unknown) => api('/api/songs', { method: 'POST', body: json(body) });
  const OL = '<?xml version="1.0"?><song><properties><titles><title>Rei Sobre Todos</title></titles><authors><author>Rui</author></authors></properties><lyrics><verse name="v1"><lines>Rei sobre todos<br/>Senhor do universo</lines></verse><verse name="c1"><lines>Aleluia ao Cordeiro<br/>Aleluia ao Rei</lines></verse></lyrics></song>';

  it('cria, avisa de duplicados, favorita, edita e apaga', async () => {
    const r1 = await create({ title: 'Em Tua Presença', sections: [sec('s1', 'verse', 'Verso 1', 'Em tua presença\nencontro a paz')] });
    expect(r1.status).toBe(201);
    const a = (await r1.json()) as SongRes;
    expect(a.duplicates).toEqual([]);
    const r2 = await create({ title: 'EM TUA PRESENCA', sections: [sec('s1', 'verse', 'Verso 1', 'outra letra')] });
    expect(((await r2.json()) as SongRes).duplicates).toEqual([a.song.id]);
    expect((await create({ title: '', sections: [] })).status).toBe(400);
    expect((await create({ title: 'x', sections: [sec('s1', 'verse', 'V', 'a')], arrangements: [{ id: 'a1', name: 'n', order: ['zz'] }] })).status).toBe(400);

    expect((await api(`/api/songs/${a.song.id}/favorite`, { method: 'PUT', body: json({ favorite: true }) })).status).toBe(200);
    const list = (await (await api('/api/songs')).json()) as Array<{ id: string; favorite: boolean }>;
    expect(list.find((x) => x.id === a.song.id)?.favorite).toBe(true);

    const put = await api(`/api/songs/${a.song.id}`, { method: 'PUT', body: json({ title: 'Em Tua Presença (ao vivo)', sections: [sec('s1', 'verse', 'Verso 1', 'nova')] }) });
    expect(((await put.json()) as SongRes).song.title).toBe('Em Tua Presença (ao vivo)');
    expect((await api('/api/songs/nao-existe', { method: 'PUT', body: json({ title: 'x', sections: [sec('s1', 'verse', 'V', 'a')] }) })).status).toBe(404);

    expect((await api(`/api/songs/${a.song.id}`, { method: 'DELETE' })).status).toBe(204);
    expect(((await (await api('/api/songs')).json()) as Array<{ id: string }>).some((x) => x.id === a.song.id)).toBe(false);
  });

  it('insere no culto pelo arranjo, divide linhas longas, herda o tema e regista o histórico', async () => {
    const svc = (await (await api('/api/services', { method: 'POST', body: json({ name: 'Culto dos Louvores' }) })).json()) as { id: string };
    await api(`/api/services/${svc.id}/slides`, { method: 'POST', body: json({ contents: [content('abertura', { themeId: 'sober' })] }) });
    const r = await create({
      title: 'Santo', sections: [sec('s1', 'verse', 'Verso 1', 'l1\nl2\nl3\nl4\nl5'), sec('s2', 'chorus', 'Refrão', 'Santo, santo')],
      arrangements: [{ id: 'a1', name: 'Domingo', order: ['s2', 's1', 's2'] }],
    });
    const { song } = (await r.json()) as SongRes;
    const ins = await api(`/api/songs/${song.id}/insert`, { method: 'POST', body: json({ serviceId: svc.id, arrangementId: 'a1', maxLines: 3 }) });
    expect(ins.status).toBe(201);
    const slides = (await (await api(`/api/services/${svc.id}/slides`)).json()) as Array<{ content: { text: string; title: string; themeId: string | null; groupLabel: string | null } }>;
    expect(slides.slice(1).map((s) => s.content.title)).toEqual(['Refrão', 'Verso 1 (1/2)', 'Verso 1 (2/2)', 'Refrão']);
    expect(slides[2]!.content.text).toBe('l1\nl2\nl3');
    expect(slides.slice(1).every((s) => s.content.themeId === 'sober' && s.content.groupLabel === 'Santo')).toBe(true);
    const hist = (await (await api(`/api/songs/${song.id}/history`)).json()) as Array<{ serviceName: string }>;
    expect(hist).toHaveLength(1);
    expect(hist[0]!.serviceName).toBe('Culto dos Louvores');
    const after = ((await (await api('/api/songs')).json()) as Array<{ id: string; useCount: number }>).find((x) => x.id === song.id);
    expect(after?.useCount).toBe(1);
    expect((await api(`/api/songs/${song.id}/insert`, { method: 'POST', body: json({ serviceId: svc.id, arrangementId: 'zz' }) })).status).toBe(400);
    expect((await api(`/api/songs/${song.id}/insert`, { method: 'POST', body: json({ serviceId: 'nao' }) })).status).toBe(404);
  });

  it('importa em lote OpenLyrics e texto, salta duplicados e relata erros por ficheiro', async () => {
    const body = { files: [
      { name: 'rei.xml', content: OL },
      { name: 'Quão Grande.txt', content: 'Senhor meu Deus\nquando eu maravilhado\n\n[Refrão]\nCanta minh’alma\nA ti Senhor' },
      { name: 'vazio.txt', content: '   ' },
      { name: 'rei-de-novo.xml', content: OL },
      { name: 'estragado.xml', content: '<song><lyrics></lyrics></song>' },
    ] };
    const res = await api('/api/songs/import', { method: 'POST', body: json(body) });
    expect(res.status).toBe(200);
    const out = (await res.json()) as { created: number; duplicates: number; errors: number; report: Array<{ name: string; status: string; error?: string; title?: string }> };
    expect(out).toMatchObject({ created: 2, duplicates: 1, errors: 2 });
    expect(out.report.find((x) => x.name === 'rei-de-novo.xml')?.status).toBe('duplicate');
    expect(out.report.find((x) => x.name === 'vazio.txt')?.error).toBe('empty');
    expect(out.report.find((x) => x.name === 'estragado.xml')?.error).toBe('no_lyrics');
    expect(out.report.find((x) => x.name === 'Quão Grande.txt')?.title).toBe('Quão Grande');
    const again = (await (await api('/api/songs/import', { method: 'POST', body: json({ files: [{ name: 'rei.xml', content: OL }], keepDuplicates: true }) })).json()) as { created: number };
    expect(again.created).toBe(1);
    const groups = (await (await api('/api/songs/duplicates')).json()) as string[][];
    expect(groups.some((g) => g.length >= 2)).toBe(true);
  });

  it('o Quick Find acha músicas pelo título, autor e por um trecho da letra', async () => {
    await create({ title: 'Nome Sobre Todo Nome', authors: 'Zélia Costa', sections: [sec('s1', 'verse', 'Verso 1', 'Tua graça me alcançou\nnas profundezas do mar')] });
    type R = { kind: string; title: string; songId?: string; snippet: string | null };
    const f = async (q: string) => (await (await api(`/api/search?q=${encodeURIComponent(q)}`)).json()) as R[];
    expect((await f('nome sobre')).find((r) => r.kind === 'song')?.songId).toBeTruthy();
    expect((await f('profundezas do mar')).find((r) => r.kind === 'song')?.title).toBe('Nome Sobre Todo Nome');
    expect((await f('zelia')).some((r) => r.kind === 'song')).toBe(true);
  });

  it('o telemóvel e o palco não acedem à biblioteca musical', async () => {
    const t = srv.issueDevice('remote', 'Tel').token;
    expect((await api('/api/songs', { token: t })).status).toBe(403);
    expect((await api('/api/songs/import', { method: 'POST', token: t, body: json({ files: [{ name: 'a.txt', content: 'x' }] }) })).status).toBe(403);
  });
});
