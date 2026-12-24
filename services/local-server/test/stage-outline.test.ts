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
