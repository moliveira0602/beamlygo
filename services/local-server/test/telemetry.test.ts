import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startLocalServer, type LocalServer } from '../src/index';
import { isLanAllowedRoute } from '../src/security';

let dir: string;
let srv: LocalServer;
let op: string;
let sent: Array<{ url: string; body: any }>;
let fail = false;
let hold: Promise<void> | null = null;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'beamly-tel-'));
  sent = []; fail = false; hold = null;
  const fake = (async (url: string, init: RequestInit) => {
    if (fail) throw new Error('offline');
    sent.push({ url, body: JSON.parse(String(init.body)) });
    if (hold && url.endsWith('report_status')) await hold;
    return new Response('"ok"');
  }) as unknown as typeof fetch;
  srv = await startLocalServer({ dataDir: dir, version: '9.9.9', lanPort: 0, telemetry: { url: 'https://x.supabase.co', publishableKey: 'sb_publishable_test' }, telemetryFetch: fake });
  op = srv.issueDevice('operator', 'Studio').token;
});
afterEach(async () => { await srv.close(); rmSync(dir, { recursive: true, force: true }); });

const call = async (method: string, body?: unknown) => (await fetch(`${srv.url}/api/telemetry`, {
  method, headers: { authorization: `Bearer ${op}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
})).json() as Promise<any>;

describe('estado da instalação', () => {
  it('não envia nada sem autorização', async () => {
    expect(await call('GET')).toMatchObject({ configured: true, decided: false, enabled: false, installationId: null });
    expect(sent).toHaveLength(0);
  });

  it('com autorização envia só dados técnicos; a identificação é uma escolha à parte', async () => {
    srv.db.createService('Culto secreto');
    srv.db.setSetting('profile', { name: 'Igreja Central', city: 'Porto', responsible: 'R', email: 'a@b.pt' });
    await call('PUT', { enabled: true, shareIdentity: false });
    const first = sent[0]!.body;
    expect(sent[0]!.url).toBe('https://x.supabase.co/rest/v1/rpc/report_status');
    expect(first.p_secret).toHaveLength(64);
    expect(first.p_report).toMatchObject({ appVersion: '9.9.9', health: expect.any(String), metrics: { services: 1 } });
    expect(JSON.stringify(first)).not.toMatch(/Culto secreto|Igreja Central|a@b\.pt/);
    await call('PUT', { enabled: true, shareIdentity: true });
    expect(sent[1]!.body.p_report).toMatchObject({ churchName: 'Igreja Central', contactEmail: 'a@b.pt' });
    expect(sent[1]!.body.p_id).toBe(first.p_id);
  });

  it('sem internet regista a falha sem rebentar; apagar pede a remoção e desliga', async () => {
    fail = true;
    expect(await call('PUT', { enabled: true, shareIdentity: false })).toMatchObject({ enabled: true, lastError: 'offline', lastSentAt: null });
    fail = false;
    expect(await call('DELETE')).toMatchObject({ enabled: false, installationId: null });
    expect(sent.at(-1)!.url).toMatch(/forget_installation$/);
  });

  it('apagar espera pelo envio em curso, que não volta a criar o que foi apagado', async () => {
    let release!: () => void;
    hold = new Promise<void>((r) => { release = r; });
    const enable = call('PUT', { enabled: true, shareIdentity: false });
    while (!sent.length) await new Promise((r) => setTimeout(r, 10)); // o envio está a meio
    const erase = call('DELETE');
    await new Promise((r) => setTimeout(r, 100));
    expect(sent).toHaveLength(1); // o pedido de remoção ainda não saiu
    release();
    await enable;
    expect(await erase).toMatchObject({ enabled: false, lastSentAt: null });
    expect(sent.at(-1)!.url).toMatch(/forget_installation$/);
  });

  it('o segredo não sai pelas definições e a rede não chega a estas rotas', async () => {
    await call('PUT', { enabled: true, shareIdentity: false });
    const r = await fetch(`${srv.url}/api/settings/telemetry`, { headers: { authorization: `Bearer ${op}` } });
    expect(r.status).toBe(404);
    expect(isLanAllowedRoute('GET', '/api/telemetry')).toBe(false);
    expect(isLanAllowedRoute('PUT', '/api/telemetry')).toBe(false);
  });
});
