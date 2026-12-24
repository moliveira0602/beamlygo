import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startLocalServer, type LocalServer } from '../src/index';

let dir: string; let srv: LocalServer; let op: string; let stage: string; let display: string;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'beamly-outline-'));
  srv = await startLocalServer({ dataDir: dir, version: 'test' });
  op = srv.issueDevice('operator', 'Studio').token;
  stage = srv.issueDevice('stage', 'Pastor').token;
  display = srv.issueDevice('display', 'Projetor').token;
});
afterEach(async () => { await srv.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }); });

const call = (path: string, token: string, method = 'GET', body?: unknown) => fetch(srv.url + path, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
const page = async () => ((await (await call('/api/outline', op)).json()) as { page: number; total: number });

describe('esboço da pregação', () => {
  it('o operador escreve; o palco só vira páginas, sem sair dos limites; o projetor não toca em nada', async () => {
    expect(((await (await call('/api/outline', op, 'PUT', { text: 'Um\n\nDois\n\nTrês' })).json()) as { total: number }).total).toBe(3);
    expect((await call('/api/outline/step', stage, 'POST', { delta: 1 })).status).toBe(204);
    expect((await page()).page).toBe(1);
    for (let i = 0; i < 5; i++) await call('/api/outline/step', stage, 'POST', { delta: 1 });
    expect((await page()).page).toBe(2);
    expect((await call('/api/outline', stage)).status).toBe(403);
    expect((await call('/api/outline', stage, 'PUT', { text: 'x' })).status).toBe(403);
    expect((await call('/api/outline/step', display, 'POST', { delta: -1 })).status).toBe(403);
  });
});

describe('ecrãs de palco na rede', () => {
  it('o operador escolhe o que um tablet mostra; o tablet recebe e a escolha fica', async () => {
    const connect = (layout: string) => new Promise<{ ws: WebSocket; got: string[] }>((resolve) => {
      const got: string[] = [];
      const ws = new WebSocket(`${srv.url.replace('http', 'ws')}/ws?layout=${layout}`, { headers: { authorization: `Bearer ${stage}` } } as never);
      ws.addEventListener('message', (e) => { const m = JSON.parse(String(e.data)) as { type: string; layout?: string }; if (m.type === 'layout') got.push(m.layout!); });
      ws.addEventListener('open', () => resolve({ ws, got }));
    });
    const screens = async () => (await (await call('/api/stage/screens', op)).json()) as Array<{ id: string; name: string; online: boolean; layout: string | null }>;

    const first = await connect('pastor');
    const [screen] = await screens();
    expect(screen).toMatchObject({ name: 'Pastor', online: true, layout: 'pastor' });
    expect((await call(`/api/stage/screens/${screen!.id}/layout`, stage, 'POST', { layout: 'clock' })).status).toBe(403);
    expect((await call(`/api/stage/screens/${screen!.id}/layout`, op, 'POST', { layout: 'nada' })).status).toBe(400);
    expect((await call(`/api/stage/screens/${screen!.id}/layout`, op, 'POST', { layout: 'musician' })).status).toBe(204);
    await expect.poll(() => first.got).toEqual(['musician']);
    first.ws.close();
    await expect.poll(async () => (await screens())[0]!.online).toBe(false);

    const again = await connect('pastor'); // o endereço antigo não desfaz a escolha
    await expect.poll(() => again.got).toEqual(['musician']);
    again.ws.close();
  });
});
