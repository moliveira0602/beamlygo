import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import WebSocket from 'ws';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startLocalServer, type LocalServer } from '../src/index';
import { lanAddresses } from '../src/security';

const LAN = lanAddresses()[0]?.ip;
const maybe = LAN ? describe : describe.skip; // sem interface de rede não há como testar o listener LAN

let dir: string;
let srv: LocalServer;
let op: string;
const dirs: string[] = [];
const json = (b: unknown) => JSON.stringify(b);
const content = (text: string) => ({ kind: 'song', title: 'B', text, reference: null, groupLabel: null, backgroundMediaId: null });

async function boot(dataDir = dir) {
  srv = await startLocalServer({ dataDir, version: 'test', lanPort: 0 });
  op = srv.issueDevice('operator', 'Studio').token;
}
beforeEach(async () => { dir = mkdtempSync(join(tmpdir(), 'beamly-remote-')); dirs.push(dir); await boot(); });
afterEach(async () => { await srv.close().catch(() => {}); while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

const local = (path: string, init: RequestInit = {}) =>
  fetch(srv.url + path, { ...init, headers: { authorization: `Bearer ${op}`, ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers as object) } });
const lan = (path: string, init: RequestInit & { token?: string } = {}) => {
  const { token, ...rest } = init;
  return fetch(`http://${LAN}:${srv.lan.port}${path}`, { ...rest, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(rest.body ? { 'content-type': 'application/json' } : {}), ...(rest.headers as object) } });
};

async function pairRemote(name = 'iPhone') {
  const p = await (await local('/api/remote/pair', { method: 'POST', body: json({ name }) })).json() as { code: string; urls: Array<{ ip: string; url: string }>; sessionHours: number };
  const r = await lan('/api/pair/redeem', { method: 'POST', body: json({ code: p.code }) });
  const cookie = r.headers.get('set-cookie')!.split(';')[0]!;
  const token = cookie.split('=')[1]!;
  return { p, r, cookie, token };
}

async function wsLan(token: string, headers: Record<string, string> = {}) {
  const ws = new WebSocket(`ws://${LAN}:${srv.lan.port}/ws`, { headers: { authorization: `Bearer ${token}`, ...headers } });
  const msgs: any[] = [];
  ws.on('message', (d) => msgs.push(JSON.parse(d.toString())));
  await new Promise<void>((res, rej) => { ws.once('open', () => res()); ws.once('error', rej); ws.once('unexpected-response', (_q, r) => rej(new Error(`HTTP ${r.statusCode}`))); });
  const wait = async (pred: (m: any) => boolean, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { const f = msgs.find(pred); if (f) return f; await new Promise((r) => setTimeout(r, 20)); } return undefined; };
  return { ws, msgs, wait, send: (command: unknown, id = randomUUID()) => { ws.send(json({ v: 1, id, command })); return id; } };
}

async function seedService() {
  const s = await (await local('/api/services', { method: 'POST', body: json({ name: 'Domingo' }) })).json() as { id: string };
  const slides = await (await local(`/api/services/${s.id}/slides`, { method: 'POST', body: json({ contents: [content('Um'), content('Dois'), content('Três')] }) })).json() as Array<{ id: string }>;
  srv.live.execute('operator', { type: 'service.load', serviceId: s.id });
  return { s, slides };
}

describe('Remote desligado por omissão', () => {
  it('não há listener de rede nem emparelhamento até o operador ligar', async () => {
    expect(srv.lan.enabled).toBe(false);
    const r = await local('/api/remote/pair', { method: 'POST', body: json({}) });
    expect(r.status).toBe(409);
    expect(((await (await local('/api/remote/info')).json()) as { enabled: boolean }).enabled).toBe(false);
  });
  it('as rotas de gestão do Remote são só locais e só do operador', async () => {
    const remote = srv.issueDevice('remote', 'x').token;
    const r = await fetch(`${srv.url}/api/remote/info`, { headers: { authorization: `Bearer ${remote}` } });
    expect(r.status).toBe(403);
  });
});

maybe('Remote pela rede (listener LAN)', () => {
  beforeEach(async () => { await srv.lan.enable(); });

  it('o listener responde na interface de rede e o URL do QR leva o código no fragmento', async () => {
    expect((await lan('/healthz')).status).toBe(200);
    const { p } = await pairRemote();
    expect(p.urls[0]!.url).toMatch(new RegExp(`^http://${LAN!.replaceAll('.', '\\.')}:${srv.lan.port}/remote/#\\d{7}$`));
    expect(p.sessionHours).toBe(12);
  });

  it('emparelhar: código de uso único → cookie httpOnly/Strict; reutilizar falha', async () => {
    const { r, p, cookie } = await pairRemote();
    expect(r.status).toBe(200);
    expect(r.headers.get('set-cookie')).toMatch(/HttpOnly/i);
    expect(r.headers.get('set-cookie')).toMatch(/SameSite=Strict/i);
    const again = await lan('/api/pair/redeem', { method: 'POST', body: json({ code: p.code }) });
    expect(again.status).toBe(400);
    const me = await lan('/api/me', { headers: { cookie } });
    expect((await me.json() as { role: string }).role).toBe('remote');
  });

  it('código errado, expirado ou malformado é recusado', async () => {
    expect((await lan('/api/pair/redeem', { method: 'POST', body: json({ code: '0000000' }) })).status).toBe(400);
    expect((await lan('/api/pair/redeem', { method: 'POST', body: json({ code: 'abc' }) })).status).toBe(400);
    const { code } = srv.db.createPairing('remote', 'velho', -1);
    expect((await lan('/api/pair/redeem', { method: 'POST', body: json({ code }) })).status).toBe(400);
  });

  it('muitos códigos errados, de vários endereços, anulam os códigos por usar', async () => {
    const { code } = srv.db.createPairing('remote', 'novo');
    const wrong = { method: 'POST', body: json({ code: '0000000' }) };
    // o limite por endereço são 8: 8 deste computador e 4 da rede
    for (let i = 0; i < 8; i++) expect((await local('/api/pair/redeem', wrong)).status).toBe(400);
    for (let i = 0; i < 4; i++) expect((await lan('/api/pair/redeem', wrong)).status).toBe(400);
    expect(srv.db.redeemPairing(code)).toBeNull();
  });

  it('um aparelho não acumula ligações: ficam as mais recentes', async () => {
    const { token } = await pairRemote();
    const first = await wsLan(token);
    const closed = new Promise<number>((res) => first.ws.once('close', (code) => res(code)));
    const rest = [];
    for (let i = 0; i < 6; i++) rest.push(await wsLan(token));
    expect(await closed).toBe(4429);
    expect(srv.live.lanClientCount).toBe(6);
    for (const c of rest) c.ws.close();
  });

  it('o token do operador NÃO funciona a partir da rede', async () => {
    expect((await lan('/api/me', { token: op })).status).toBe(401);
    expect((await lan('/api/services', { token: op })).status).toBe(401);
  });

  it('da rede só se acede à superfície do Remote (allowlist de rotas)', async () => {
    const { token } = await pairRemote();
    expect((await lan('/api/services', { token })).status).toBe(200);
    for (const [path, method] of [['/api/devices', 'GET'], ['/api/library', 'GET'], ['/api/media', 'GET'], ['/api/remote/info', 'GET'], ['/api/live', 'GET'], ['/api/settings/locale', 'GET'], ['/api/services', 'POST']] as const) {
      const r = await lan(path, { method, token, ...(method === 'POST' ? { body: json({ name: 'x' }) } : {}) });
      expect(r.status, `${method} ${path}`).toBe(403);
    }
  });

  it('o Remote lê slides sem notas privadas', async () => {
    const { s, slides } = await seedService();
    await local(`/api/slides/${slides[0]!.id}/note`, { method: 'PUT', body: json({ note: 'SEGREDO' }) });
    const { token } = await pairRemote();
    const body = await (await lan(`/api/services/${s.id}/slides`, { token })).text();
    expect(body).not.toContain('SEGREDO');
    expect(body).toContain('Um');
  });

  it('controla a projeção pela rede (next/prev/blank/take) e não pode usar comandos de operador', async () => {
    const { slides } = await seedService();
    const { token } = await pairRemote();
    const remote = await wsLan(token);
    const display = await wsLan(srv.issueDevice('display', 'Sala').token);

    const n = remote.send({ type: 'live.next' });
    expect((await remote.wait((m) => m.type === 'ack' && m.id === n))?.ok).toBe(true);
    expect((await display.wait((m) => m.liveSlide?.content.text === 'Um'))).toBeTruthy();
    remote.send({ type: 'live.next' });
    expect((await display.wait((m) => m.liveSlide?.content.text === 'Dois'))).toBeTruthy();

    const bad = remote.send({ type: 'live.direct', on: true });
    expect((await remote.wait((m) => m.type === 'nack' && m.id === bad))?.code).toBe('forbidden');
    const bad2 = remote.send({ type: 'service.load', serviceId: 'x' });
    expect((await remote.wait((m) => m.type === 'nack' && m.id === bad2))?.code).toBe('forbidden');

    remote.send({ type: 'preview.select', slideId: slides[2]!.id });
    await new Promise((r) => setTimeout(r, 100));
    expect(srv.live.current.live?.slideId).toBe(slides[1]!.id); // preview não mexe no ar
    remote.send({ type: 'live.take' });
    expect((await display.wait((m) => m.liveSlide?.content.text === 'Três'))).toBeTruthy();
    remote.send({ type: 'live.blank', on: true });
    expect((await display.wait((m) => m.state?.blank === true))).toBeTruthy();
  });

  it('comando repetido (duplo toque / reenvio) executa uma só vez', async () => {
    await seedService();
    const { token } = await pairRemote();
    const remote = await wsLan(token);
    const id = randomUUID();
    remote.ws.send(json({ v: 1, id, command: { type: 'live.next' } }));
    remote.ws.send(json({ v: 1, id, command: { type: 'live.next' } }));
    await remote.wait((m) => m.type === 'ack' && m.duplicate);
    expect(srv.live.current.live?.slideId).toBeTruthy();
    const idx = (await (await local(`/api/services/${srv.live.current.serviceId}/slides`)).json() as Array<{ id: string }>).findIndex((s) => s.id === srv.live.current.live!.slideId);
    expect(idx).toBe(0);
  });

  it('limita a taxa de comandos por ligação', async () => {
    await seedService();
    const { token } = await pairRemote();
    const remote = await wsLan(token);
    for (let i = 0; i < 80; i++) remote.send({ type: 'live.blank', on: i % 2 === 0 });
    expect(await remote.wait((m) => m.type === 'nack' && m.code === 'rate_limited')).toBeTruthy();
    expect((await fetch(`http://${LAN}:${srv.lan.port}/healthz`)).status).toBe(200); // servidor intacto
  });

  it('rejeita Host forjado e Origin de outro site na rede', async () => {
    const status = await new Promise<number>((res) => {
      http.request({ host: LAN, port: srv.lan.port, path: '/healthz', headers: { host: 'evil.example.com' } }, (r) => res(r.statusCode!)).end();
    });
    expect(status).toBe(421);
    const { token } = await pairRemote();
    await expect(wsLan(token, { origin: 'https://evil.example.com' })).rejects.toThrow(/403/);
    expect((await lan('/api/pair/redeem', { method: 'POST', body: json({ code: '1234567' }), headers: { origin: 'https://evil.example.com' } })).status).toBe(403);
  });

  it('sessão do Remote expira', async () => {
    const { token, p } = await pairRemote();
    expect((await lan('/api/me', { token })).status).toBe(200);
    const dev = srv.db.listDevices().find((d) => d.name === 'iPhone')!;
    expect(dev.expiresAt).not.toBeNull();
    expect(p.sessionHours).toBe(12);
    srv.db.raw.prepare('UPDATE device SET expires_at = ? WHERE id = ?').run(new Date(Date.now() - 1000).toISOString(), dev.id);
    expect((await lan('/api/me', { token })).status).toBe(401);
  });

  it('uma ligação já aberta perde o controlo quando a sessão expira', async () => {
    const { token } = srv.issueDevice('remote', 'curto', 1 / 3600); // 1 segundo
    const c = await wsLan(token);
    const closed = new Promise<number>((res) => c.ws.once('close', (code) => res(code)));
    await new Promise((r) => setTimeout(r, 1100));
    const before = srv.live.current.seq;
    c.send({ type: 'blank', on: true });
    expect(await closed).toBe(4401);
    expect(srv.live.current.seq).toBe(before);
  });

  it('o emparelhamento não aceita corpos grandes', async () => {
    const r = await lan('/api/pair/redeem', { method: 'POST', body: Buffer.alloc(2 * 1024 * 1024), headers: { 'content-type': 'application/octet-stream' } });
    expect(r.status).toBe(413);
  });

  it('revogar um dispositivo corta a ligação imediatamente', async () => {
    const { token } = await pairRemote('Tablet');
    const remote = await wsLan(token);
    const closed = new Promise<number>((r) => remote.ws.once('close', (c) => r(c)));
    const dev = srv.db.listDevices().find((d) => d.name === 'Tablet')!;
    expect((await local(`/api/devices/${dev.id}`, { method: 'DELETE' })).status).toBe(204);
    expect(await closed).toBe(4401);
    expect((await lan('/api/me', { token })).status).toBe(401);
  });

  it('desligar o Remote corta as ligações e recusa novas; o Studio local continua', async () => {
    const { token } = await pairRemote();
    const remote = await wsLan(token);
    const port = srv.lan.port;
    const closed = new Promise<number>((r) => remote.ws.once('close', (c) => r(c)));
    const off = await local('/api/remote/enable', { method: 'POST', body: json({ enabled: false }) });
    expect(((await off.json()) as { enabled: boolean }).enabled).toBe(false);
    expect([4403, 1006]).toContain(await closed);
    await expect(fetch(`http://${LAN}:${port}/healthz`)).rejects.toThrow();
    expect((await local('/api/me')).status).toBe(200);
  });

  it('a preferência "Remote ligado" sobrevive ao reinício; desligado também', async () => {
    await srv.close();
    await boot(dir);
    expect(srv.lan.enabled).toBe(true);
    await local('/api/remote/enable', { method: 'POST', body: json({ enabled: false }) });
    await srv.close();
    await boot(dir);
    expect(srv.lan.enabled).toBe(false);
  });

  it('diagnóstico: auto-teste do listener e lista de remotes', async () => {
    const { token } = await pairRemote('Pastor');
    await wsLan(token);
    const d = await (await local('/api/remote/diagnostics')).json() as { selfCheck: string; lanClients: number; remotes: Array<{ name: string; online: boolean }>; addresses: unknown[] };
    expect(d.selfCheck).toBe('ok');
    expect(d.lanClients).toBe(1);
    expect(d.remotes.find((r) => r.name === 'Pastor')?.online).toBe(true);
  });

  it('a CSP das páginas inclui o WebSocket do próprio host (Safari/iOS)', async () => {
    const dist = mkdtempSync(join(tmpdir(), 'beamly-www-'));
    dirs.push(dist);
    const { writeFileSync, mkdirSync } = await import('node:fs');
    mkdirSync(join(dist, 'remote'));
    writeFileSync(join(dist, 'remote', 'index.html'), '<!doctype html><title>r</title>');
    await srv.close();
    srv = await startLocalServer({ dataDir: dir, version: 't', lanPort: 0, webRoots: { remote: join(dist, 'remote') } });
    await srv.lan.enable();
    const r = await lan('/remote/');
    expect(r.status).toBe(200);
    expect(r.headers.get('content-security-policy')).toContain(`ws://${LAN}:${srv.lan.port}`);
    expect(r.headers.get('content-security-policy')).not.toContain("'unsafe-eval'");
  });
});

maybe('desemparelhar a partir do telemóvel', () => {
  it('POST /api/logout revoga o próprio dispositivo', async () => {
    await srv.lan.enable();
    const { token, cookie } = await pairRemote('Saída');
    const r = await lan('/api/logout', { method: 'POST', headers: { cookie } });
    expect(r.status).toBe(200);
    expect((await lan('/api/me', { token })).status).toBe(401);
    // o operador não consegue fazer logout por esta rota (é para dispositivos de rede)
    expect((await local('/api/logout', { method: 'POST' })).status).toBe(403);
  });
});

maybe('Monitor de palco pela rede', () => {
  beforeEach(async () => { await srv.lan.enable(); });
  const pairStage = async (layout?: string) => {
    const p = await (await local('/api/remote/pair', { method: 'POST', body: json({ name: 'Tablet palco', role: 'stage', ...(layout ? { layout } : {}) }) })).json() as { code: string; role: string; urls: Array<{ url: string }> };
    const r = await lan('/api/pair/redeem', { method: 'POST', body: json({ code: p.code }) });
    return { p, r, token: r.headers.get('set-cookie')!.split(';')[0]!.split('=')[1]! };
  };

  it('emparelha um tablet com papel stage; o URL leva o layout na query e o código no fragmento', async () => {
    const { p, r } = await pairStage('musician');
    expect(p.role).toBe('stage');
    const u = new URL(p.urls[0]!.url);
    expect(u.pathname).toBe('/stage/');
    expect(u.searchParams.get('layout')).toBe('musician');
    expect(u.hash).toBe(`#${p.code}`);
    expect(u.search).not.toContain(p.code);
    expect(((await r.json()) as { role: string }).role).toBe('stage');
  });

  it('um layout inválido é rejeitado (400) e sem layout o URL não tem query', async () => {
    expect((await local('/api/remote/pair', { method: 'POST', body: json({ role: 'stage', layout: 'x' }) })).status).toBe(400);
    expect((await local('/api/remote/pair', { method: 'POST', body: json({ role: 'operator' }) })).status).toBe(400);
    const { p } = await pairStage();
    expect(new URL(p.urls[0]!.url).search).toBe('');
  });

  it('a página do palco é servida na rede só se existir webRoot; a API de edição e as mensagens dão 403/401', async () => {
    const { token } = await pairStage();
    for (const [method, path] of [['PUT', '/api/stage/message'], ['PUT', '/api/slides/x/stage-note'], ['POST', '/api/services'], ['GET', '/api/devices']] as const) {
      const res = await lan(path, { method, token, body: method === 'GET' ? undefined : json({ text: 'x', note: 'x', name: 'x' }) });
      expect([401, 403, 404]).toContain(res.status);
      expect(res.status).not.toBe(200);
    }
    // o token do palco não serve para ver as notas privadas dos slides
    const s = await (await local('/api/services', { method: 'POST', body: json({ name: 'S' }) })).json() as { id: string };
    await local(`/api/services/${s.id}/slides`, { method: 'POST', body: json({ contents: [content('um')], notes: ['PRIVADA'] }) });
    const list = await (await lan(`/api/services/${s.id}/slides`, { token })).text();
    expect(list).not.toContain('PRIVADA');
  });

  it('o palco ligado pela rede recebe a StageView e nunca consegue enviar comandos', async () => {
    const { token } = await pairStage('pastor');
    const ws = new WebSocket(`ws://${LAN}:${srv.lan.port}/ws`, { headers: { authorization: `Bearer ${token}`, origin: `http://${LAN}:${srv.lan.port}` } });
    const msgs: any[] = [];
    ws.on('message', (d) => msgs.push(JSON.parse(d.toString())));
    await new Promise<void>((res, rej) => { ws.once('open', () => res()); ws.once('error', rej); });
    await new Promise((res) => setTimeout(res, 200));
    expect(msgs.some((m) => m.type === 'stage')).toBe(true);
    ws.send(JSON.stringify({ v: 1, id: randomUUID(), command: { type: 'live.blank' } }));
    await new Promise((res) => setTimeout(res, 200));
    expect(msgs.find((m) => m.type === 'nack')).toMatchObject({ code: 'forbidden' });
    expect(srv.live.current.blank).toBe(false);
    ws.close();
  });
});
