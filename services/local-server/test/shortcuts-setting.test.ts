import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startLocalServer, type LocalServer } from '../src/index';

let dir: string; let srv: LocalServer; let op: string;
beforeEach(async () => { dir = mkdtempSync(join(tmpdir(), 'beamly-sc-')); srv = await startLocalServer({ dataDir: dir, version: 't' }); op = srv.issueDevice('operator', 'S').token; });
afterEach(async () => { await srv.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }); });

const put = (value: unknown, token = op) => fetch(`${srv.url}/api/settings/shortcuts`, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ value }) });
const get = async () => ((await (await fetch(`${srv.url}/api/settings/shortcuts`, { headers: { authorization: `Bearer ${op}` } })).json()) as { value: unknown }).value;

describe('definição "shortcuts"', () => {
  it('guarda e devolve um objeto; aceita null (repor)', async () => {
    expect(await get()).toBeNull();
    const v = { keys: { next: ['n'] }, combos: { quickFind: 'j' } };
    expect((await put(v)).status).toBe(200);
    expect(await get()).toEqual(v);
    expect((await put(null)).status).toBe(200);
    expect(await get()).toBeNull();
  });
  it('recusa lixo: texto, lista e objetos enormes', async () => {
    for (const bad of ['texto', 42, [1, 2], { x: 'a'.repeat(3000) }]) expect((await put(bad)).status, JSON.stringify(bad).slice(0, 30)).toBe(400);
    expect(await get()).toBeNull();
  });
  it('fica bloqueada com o Safe Mode ligado (como o idioma)', async () => {
    await fetch(`${srv.url}/api/safe`, { method: 'PUT', headers: { authorization: `Bearer ${op}`, 'content-type': 'application/json' }, body: JSON.stringify({ manual: true }) });
    expect((await put({ keys: {} })).status).toBe(423);
    await fetch(`${srv.url}/api/safe`, { method: 'PUT', headers: { authorization: `Bearer ${op}`, 'content-type': 'application/json' }, body: JSON.stringify({ manual: false }) });
    expect((await put({ keys: {} })).status).toBe(200);
  });
  it('um Remote não a consegue alterar', async () => {
    const remote = srv.issueDevice('remote', 'Tel').token;
    expect((await put({ keys: {} }, remote)).status).toBe(403);
  });
});
