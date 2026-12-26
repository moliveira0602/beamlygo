import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startLocalServer, type LocalServer } from '../src/index';
import { isLanAllowedRoute } from '../src/security';

let dir: string;
let srv: LocalServer;
let op: string;
let answer: string;
let block: boolean;
let mailOk: boolean;
let offline: boolean;
let calls: string[];
const cloud = { url: 'https://x.supabase.co', publishableKey: 'k', site: 'https://site.example' };
const form = { churchName: 'Igreja Central', city: 'Olhão', contactName: 'Ana', email: 'ana@example.org', phone: '' };

async function boot(telemetry: typeof cloud | null = cloud) {
  const fake = (async (url: string) => {
    if (offline) throw new Error('offline');
    calls.push(url.split('/').at(-1)!);
    if (url.endsWith('ativacao.php')) return new Response('{}', { status: mailOk ? 200 : 500 });
    return new Response(JSON.stringify(url.endsWith('report_status') ? 'ok' : url.endsWith('installation_blocked') ? block : answer));
  }) as unknown as typeof fetch;
  srv = await startLocalServer({ dataDir: dir, version: '1.0.0', lanPort: 0, telemetry: telemetry ?? undefined, telemetryFetch: fake });
  op = srv.issueDevice('operator', 'Studio').token;
}
beforeEach(async () => { dir = mkdtempSync(join(tmpdir(), 'beamly-act-')); answer = 'pending'; block = false; mailOk = true; offline = false; calls = []; await boot(); });
afterEach(async () => { await srv.close(); rmSync(dir, { recursive: true, force: true }); });

const call = async (method: string, path = '', body?: unknown) => {
  const r = await fetch(`${srv.url}/api/activation${path}`, { method, headers: { authorization: `Bearer ${op}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { code: r.status, body: await r.json() as any };
};
function project() {
  const s = srv.db.listServices()[0] ?? srv.db.createService('Domingo');
  if (!srv.db.listSlides(s.id).length) srv.db.addSlides(s.id, [{ kind: 'song', title: 'A', text: 'x', reference: null, groupLabel: null, backgroundMediaId: null } as never]);
  const loaded = srv.live.execute('operator', { type: 'service.load', serviceId: s.id });
  if (!loaded.ok) return loaded; // bloqueada: nem abrir o culto
  expect(srv.live.execute('operator', { type: 'preview.select', slideId: srv.db.listSlides(s.id)[0]!.id }).ok).toBe(true);
  return srv.live.execute('operator', { type: 'live.take' });
}

describe('ativação', () => {
  it('sem ativação prepara-se tudo, mas nada vai para o ar', async () => {
    expect((await call('GET')).body).toMatchObject({ required: true, status: 'none' });
    expect(project()).toEqual({ ok: false, code: 'not_activated' });
    expect(srv.live.execute('remote', { type: 'live.next' })).toMatchObject({ ok: false, code: 'not_activated' });
    expect(srv.live.execute('operator', { type: 'overlay.show', content: { kind: 'verse', title: 'B', text: 'y', reference: null, groupLabel: null, backgroundMediaId: null } as never })).toMatchObject({ code: 'not_activated' });
    expect(srv.live.current.live).toBeNull();
  });

  it('pedido, aviso por email, aceite: passa a projetar e fica ativo sem internet', async () => {
    expect((await call('POST', '', form)).body).toMatchObject({ status: 'pending', required: true });
    expect(calls).toEqual(['request_activation', 'ativacao.php']);
    expect(srv.db.getSetting<any>('profile', null)).toMatchObject({ name: 'Igreja Central', city: 'Olhão', responsible: 'Ana' });
    expect(project()).toMatchObject({ code: 'not_activated' });
    answer = 'approved';
    expect((await call('POST', '/check')).body).toMatchObject({ required: false, status: 'active' });
    expect(project()).toEqual({ ok: true });
    await srv.close(); offline = true; await boot();
    expect((await call('GET')).body.required).toBe(false);
  });

  it('se o email falhar, tenta de novo na verificação seguinte', async () => {
    mailOk = false;
    await call('POST', '', form);
    mailOk = true; calls = [];
    await call('POST', '/check'); await call('POST', '/check');
    expect(calls).toEqual(['activation_status', 'ativacao.php', 'activation_status']);
  });

  it('negado não projeta; uma decisão mudada depois ainda conta', async () => {
    await call('POST', '', form);
    answer = 'denied';
    expect((await call('POST', '/check')).body).toMatchObject({ required: true, status: 'denied' });
    answer = 'approved';
    expect((await call('POST', '/check')).body.status).toBe('active');
  });

  it('dados em falta ou sem internet: erro claro e nada muda', async () => {
    expect((await call('POST', '', { ...form, email: 'x' })).code).toBe(400);
    offline = true;
    expect(await call('POST', '', form)).toMatchObject({ code: 502, body: { error: 'unreachable' } });
    expect((await call('GET')).body.status).toBe('none');
  });

  it('uma instalação que já estava em uso não pede ativação', async () => {
    srv.db.raw.prepare("DELETE FROM settings WHERE key = 'activation'").run();
    await srv.close(); await boot();
    expect((await call('GET')).body).toMatchObject({ required: false, status: 'active' });
  });

  it('bloqueada no painel: deixa de projetar, mesmo sem internet depois, e volta ao desbloquear', async () => {
    answer = 'approved';
    await call('POST', '', form);
    block = true;
    expect((await call('POST', '/check')).body).toMatchObject({ blocked: true });
    const write = () => fetch(`${srv.url}/api/services`, { method: 'POST', headers: { authorization: `Bearer ${op}`, 'content-type': 'application/json' }, body: '{"name":"x"}' });
    expect((await write()).status).toBe(403);
    await srv.close(); offline = true; await boot();
    expect((await call('GET')).body.blocked).toBe(true);
    expect(project()).toEqual({ ok: false, code: 'access_blocked' });
    offline = false; block = false;
    expect((await call('POST', '/check')).body).toMatchObject({ blocked: false });
    expect(project()).toEqual({ ok: true });
  });

  it('um bloqueio a meio de um culto limpa o ecrã de imediato', async () => {
    answer = 'approved';
    await call('POST', '', form);
    expect(project()).toEqual({ ok: true });
    block = true;
    await call('POST', '/check');
    expect(srv.live.current).toMatchObject({ live: null, overlay: null, recovery: null });
    expect(project()).toEqual({ ok: false, code: 'access_blocked' });
  });

  it('sem Supabase configurado não há ativação, e a rede não chega a estas rotas', async () => {
    expect(isLanAllowedRoute('POST', '/api/activation')).toBe(false);
    await srv.close(); rmSync(dir, { recursive: true, force: true }); dir = mkdtempSync(join(tmpdir(), 'beamly-act-')); await boot(null);
    expect((await call('GET')).body).toMatchObject({ required: false, status: 'active' });
    expect(project()).toEqual({ ok: true });
  });
});
