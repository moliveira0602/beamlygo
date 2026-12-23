import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startLocalServer, type LocalServer } from '../src/index';

let dir: string; let srv: LocalServer; let op: string;
beforeEach(async () => { dir = mkdtempSync(join(tmpdir(), 'beamly-tm-')); srv = await startLocalServer({ dataDir: dir, version: 't' }); op = srv.issueDevice('operator', 'S').token; });
afterEach(async () => { await srv.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }); });

const api = (path: string, init: RequestInit & { token?: string } = {}) => {
  const { token = op, ...rest } = init;
  return fetch(srv.url + path, { ...rest, headers: { authorization: `Bearer ${token}`, ...(rest.body ? { 'content-type': 'application/json' } : {}) } });
};
const create = async (body: object) => api('/api/timers', { method: 'POST', body: JSON.stringify(body) });
const list = async () => (await (await api('/api/timers')).json()) as Array<{ id: string; label: string; running: boolean; elapsedMs: number; projected: boolean; durationSeconds: number }>;

interface Conn { ws: WebSocket; msgs: any[]; send: (command: unknown) => string; next: (pred: (m: any) => boolean) => Promise<any> }
async function connect(token: string): Promise<Conn> {
  const ws = new WebSocket(srv.url.replace('http', 'ws') + '/ws', { headers: { authorization: `Bearer ${token}` } });
  const msgs: any[] = []; const waiters: Array<{ pred: (m: any) => boolean; res: (m: any) => void }> = [];
  ws.on('message', (d) => { const m = JSON.parse(d.toString()); msgs.push(m); for (const w of [...waiters]) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.res(m); } });
  await new Promise<void>((res, rej) => { ws.once('open', () => res()); ws.once('error', rej); });
  return {
    ws, msgs,
    send: (command) => { const id = randomUUID(); ws.send(JSON.stringify({ v: 1, id, command })); return id; },
    next: (pred) => new Promise((res) => { const f = msgs.find(pred); if (f) return res(f); waiters.push({ pred, res }); setTimeout(() => res(undefined), 3000); }),
  };
}

describe('cronómetros livres', () => {
  it('criar, listar, validar, editar e apagar', async () => {
    expect((await create({ label: 'Pregação', mode: 'down', durationSeconds: 1800 })).status).toBe(201);
    expect((await create({ label: 'Aviso', mode: 'up' })).status).toBe(201);
    for (const bad of [{ label: '', mode: 'up' }, { label: 'x', mode: 'down', durationSeconds: 0 }, { label: 'x', mode: 'down', durationSeconds: 99999999 }, { label: 'x', mode: 'zzz' }, { mode: 'up' }]) {
      expect((await create(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    const t = await list();
    expect(t.map((x) => x.label)).toEqual(['Pregação', 'Aviso']);
    expect(t[1]!.durationSeconds).toBe(0);
    expect((await api(`/api/timers/${t[0]!.id}`, { method: 'PATCH', body: JSON.stringify({ label: 'Mensagem', durationSeconds: 900 }) })).status).toBe(200);
    expect((await list())[0]).toMatchObject({ label: 'Mensagem', durationSeconds: 900, elapsedMs: 0 });
    expect((await api(`/api/timers/${t[0]!.id}`, { method: 'PATCH', body: JSON.stringify({ label: '' }) })).status).toBe(400);
    expect((await api('/api/timers/nao-existe', { method: 'PATCH', body: JSON.stringify({ label: 'x' }) })).status).toBe(404);
    expect((await api(`/api/timers/${t[1]!.id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await api(`/api/timers/${t[1]!.id}`, { method: 'DELETE' })).status).toBe(404);
    expect(await list()).toHaveLength(1);
  });

  it('limite de 8 cronómetros', async () => {
    for (let i = 0; i < 8; i++) expect((await create({ label: `T${i}`, mode: 'up' })).status).toBe(201);
    expect((await create({ label: 'a mais', mode: 'up' })).status).toBe(409);
  });

  it('só um projetado de cada vez; o Display recebe apenas o projetado e o público nada', async () => {
    await create({ label: 'Antes do culto', mode: 'down', durationSeconds: 300 });
    await create({ label: 'Pregação', mode: 'down', durationSeconds: 1800 });
    const [a, b] = await list();
    await api(`/api/timers/${a!.id}/project`, { method: 'POST', body: JSON.stringify({ on: true }) });
    await api(`/api/timers/${b!.id}/project`, { method: 'POST', body: JSON.stringify({ on: true }) });
    expect((await list()).map((x) => x.projected)).toEqual([false, true]);

    const display = await connect(srv.issueDevice('display', 'D').token);
    const dm = await display.next((m) => m.type === 'timers');
    expect(dm.timers.map((x: any) => x.label)).toEqual(['Pregação']);
    const stage = await connect(srv.issueDevice('stage', 'P').token);
    expect((await stage.next((m) => m.type === 'timers')).timers).toHaveLength(2);
    const viewer = await connect(srv.issueDevice('viewer', 'V').token);
    await new Promise((r) => setTimeout(r, 300));
    expect(viewer.msgs.some((m) => m.type === 'timers')).toBe(false);

    await api(`/api/timers/${b!.id}/project`, { method: 'POST', body: JSON.stringify({ on: false }) });
    expect((await display.next((m) => m.type === 'timers' && m.timers.length === 0))).toBeTruthy();
    for (const c of [display, stage, viewer]) c.ws.close();
  });

  it('o Remote inicia, pausa e repõe; não cria, edita, apaga nem projeta; o Display não comanda', async () => {
    await create({ label: 'Pregação', mode: 'down', durationSeconds: 600 });
    const [t] = await list();
    const rem = await connect(srv.issueDevice('remote', 'Tel').token);
    const after = async (action: () => void, pred: (m: any) => boolean) => {
      const from = rem.msgs.length; action();
      return rem.next((m) => rem.msgs.indexOf(m) >= from && pred(m));
    };
    expect(await after(() => rem.send({ type: 'timer.start', id: t!.id }), (m) => m.type === 'timers' && m.timers[0]?.running)).toBeTruthy();
    await new Promise((r) => setTimeout(r, 1100));
    const paused = await after(() => rem.send({ type: 'timer.pause', id: t!.id }), (m) => m.type === 'timers' && m.timers[0] && !m.timers[0].running);
    expect(paused.timers[0].elapsedMs).toBeGreaterThanOrEqual(1000);
    const reset = await after(() => rem.send({ type: 'timer.reset', id: t!.id }), (m) => m.type === 'timers');
    expect(reset.timers[0]).toMatchObject({ running: false, elapsedMs: 0 });
    const id = rem.send({ type: 'timer.start', id: 'inexistente' });
    expect((await rem.next((m) => m.type === 'nack' && m.id === id)).code).toBe('unknown_timer');

    const remoteToken = srv.issueDevice('remote', 'Tel2').token;
    expect((await api('/api/timers', { token: remoteToken, method: 'POST', body: JSON.stringify({ label: 'x', mode: 'up' }) })).status).toBe(403);
    expect((await api(`/api/timers/${t!.id}`, { token: remoteToken, method: 'DELETE' })).status).toBe(403);
    expect((await api(`/api/timers/${t!.id}/project`, { token: remoteToken, method: 'POST', body: JSON.stringify({ on: true }) })).status).toBe(403);

    const disp = await connect(srv.issueDevice('display', 'D').token);
    const nid = disp.send({ type: 'timer.start', id: t!.id });
    expect((await disp.next((m) => m.type === 'nack' && m.id === nid)).code).toBe('forbidden');
    rem.ws.close(); disp.ws.close();
  });

  it('sobrevive a reinícios: parado fica igual e a correr continua a contar com o relógio real', async () => {
    await create({ label: 'Pregação', mode: 'down', durationSeconds: 600 });
    await create({ label: 'Parado', mode: 'up' });
    const [a, b] = await list();
    const rem = await connect(srv.issueDevice('remote', 'Tel').token);
    rem.send({ type: 'timer.start', id: a!.id });
    await rem.next((m) => m.type === 'timers' && m.timers[0]?.running);
    rem.ws.close();
    await srv.close();
    await new Promise((r) => setTimeout(r, 1100));
    srv = await startLocalServer({ dataDir: dir, version: 't' });
    op = srv.issueDevice('operator', 'S').token;
    const after = await list();
    expect(after.map((x) => x.id)).toEqual([a!.id, b!.id]);
    expect(after[0]).toMatchObject({ running: true });
    expect(after[0]!.elapsedMs).toBeGreaterThanOrEqual(1000);
    expect(after[1]).toMatchObject({ running: false, elapsedMs: 0 });
  });

  it('editar a duração repõe a contagem (nunca deixa um relógio a meio com outra duração)', async () => {
    await create({ label: 'X', mode: 'down', durationSeconds: 600 });
    const [t] = await list();
    const rem = await connect(srv.issueDevice('remote', 'Tel').token);
    rem.send({ type: 'timer.start', id: t!.id });
    await rem.next((m) => m.type === 'timers' && m.timers[0]?.running);
    await api(`/api/timers/${t!.id}`, { method: 'PATCH', body: JSON.stringify({ durationSeconds: 120 }) });
    expect((await list())[0]).toMatchObject({ running: false, durationSeconds: 120, elapsedMs: 0 });
    rem.ws.close();
  });
});
