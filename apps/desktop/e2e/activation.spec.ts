import { _electron as electron, expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Instalação nova: pedir a ativação, preparar sem projetar e, depois de aceite, projetar. O Supabase e o site são falsos. */
test('ativação: o pedido é enviado, só projeta depois de aceite', async () => {
  let answer = 'pending';
  const calls: Array<{ path: string; body: any }> = [];
  const cloud = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const path = req.url!.split('/').at(-1)!;
      calls.push({ path, body: JSON.parse(raw) });
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(path === 'report_status' ? 'ok' : answer));
    });
  });
  await new Promise<void>((r) => cloud.listen(0, '127.0.0.1', r));
  const dir = mkdtempSync(join(tmpdir(), 'beamly-e2e-act-'));
  const env = { ...process.env, BEAMLY_DATA_DIR: dir, BEAMLY_PORT: '0', BEAMLY_LAN_PORT: '0', BEAMLY_E2E: '1', BEAMLY_E2E_CLOUD: `http://127.0.0.1:${(cloud.address() as AddressInfo).port}`, BEAMLY_SPLASH_MS: '0', BEAMLY_NO_BUNDLED_BIBLES: '1', BEAMLY_NO_DEFAULT_PEXELS_KEY: '1' } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE;
  const exe = process.env.BEAMLY_APP_EXECUTABLE;
  const app = await electron.launch({ ...(exe ? { executablePath: exe, args: ['--lang=pt-PT'] } : { args: ['.', '--lang=pt-PT'], cwd: process.cwd() }), env, locale: 'pt-PT' });
  try {
    const find = () => app.windows().find((w) => w.url().includes('/studio/'));
    await expect.poll(() => !!find(), { timeout: 30_000 }).toBe(true);
    const studio = find()!;
    const shot = async (name: string) => { if (process.env.BEAMLY_SHOTS) await studio.screenshot({ path: join(process.env.BEAMLY_SHOTS, `${name}.png`) }); };

    await expect(studio.getByTestId('act-form')).toBeVisible();
    await shot('act-1');
    await studio.getByTestId('act-contactName').fill('Pessoa de Teste');
    await studio.getByTestId('act-churchName').fill('Igreja de Teste');
    await studio.getByTestId('act-city').fill('Olhão');
    await studio.getByTestId('act-email').fill('teste@example.org');
    await studio.getByTestId('act-send').click();
    await expect(studio.getByTestId('activation-bar')).toContainText('Pedido enviado');
    expect(calls.map((c) => c.path)).toEqual(['request_activation', 'ativacao.php']);
    expect(calls[0]!.body.p_request).toMatchObject({ churchName: 'Igreja de Teste', city: 'Olhão' });
    await shot('act-2');

    // prepara um slide e tenta projetar
    const post = (path: string, body: unknown) => studio.evaluate(async ([p, b]) => (await fetch(p as string, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json(), [path, body] as const) as Promise<any>;
    const service = await post('/api/services', { name: 'Domingo' });
    await post(`/api/services/${service.id}/slides`, { contents: [{ kind: 'song', title: 'Um', text: 'Letra de teste', reference: null, groupLabel: null, backgroundMediaId: null }] });
    await studio.getByText('Domingo').first().click();
    const live = () => studio.evaluate(async () => (await (await fetch('/api/live')).json()).live);
    await expect.poll(async () => { await studio.keyboard.press('ArrowRight'); return studio.getByText('Só é possível projetar depois da ativação.').isVisible(); }, { timeout: 15_000 }).toBe(true);
    expect(await live()).toBeNull();
    await shot('act-3');

    answer = 'approved';
    await studio.getByTestId('act-check').click();
    await expect(studio.getByTestId('activation-bar')).toBeHidden();
    await expect.poll(async () => { await studio.keyboard.press('ArrowRight'); return (await live()) !== null; }, { timeout: 15_000 }).toBe(true);
    await expect.poll(() => calls.some((c) => c.path === 'report_status' && c.body.p_report.churchName === 'Igreja de Teste')).toBe(true);
    await shot('act-4');
  } finally {
    await app.close();
    cloud.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
