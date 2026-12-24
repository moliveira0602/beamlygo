import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startLocalServer, type LocalServer } from '../src/index';

let dir: string; let srv: LocalServer; let op: string;
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'beamly-profile-'));
  srv = await startLocalServer({ dataDir: dir, version: 'test' });
  op = srv.issueDevice('operator', 'Studio').token;
});
afterEach(async () => { await srv.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }); });

const put = (value: unknown, token = op) => fetch(`${srv.url}/api/settings/profile`, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ value }) });

describe('perfil da igreja', () => {
  it('guarda o perfil, valida o logótipo e só o operador lhe mexe', async () => {
    expect((await put({ name: ' Igreja Teste ', email: 'a@b.pt' })).status).toBe(200);
    const r = await fetch(`${srv.url}/api/settings/profile`, { headers: { authorization: `Bearer ${op}` } });
    expect(((await r.json()) as { value: { name: string; logo: null } }).value).toMatchObject({ name: 'Igreja Teste', logo: null, logoOnSlides: false });
    expect((await put({ logo: 'a'.repeat(64) })).status).toBe(400); // ficheiro que não existe
    expect((await put({ name: 'x'.repeat(500) })).status).toBe(400);
    expect((await put({ name: 'x' }, srv.issueDevice('display', 'Projetor').token)).status).toBe(403);
  });
});
