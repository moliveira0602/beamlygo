import { _electron as electron, expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Com uma versão mais nova no site (falso), aparece o aviso, que se pode adiar. Nada é descarregado sozinho. */
test('atualização: a app avisa que há uma versão nova', async () => {
  const asked: string[] = [];
  const site = createServer((req, res) => {
    asked.push(req.url!);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(['windows', 'mac'].map((os) => ({ os, version: '99.0.0', file: `Beamly-99.0.0-${os === 'mac' ? 'arm64.dmg' : 'x64.exe'}`, size: 1, sha256: 'a'.repeat(64) }))));
  });
  await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
  const dir = mkdtempSync(join(tmpdir(), 'beamly-e2e-upd-'));
  const env = { ...process.env, BEAMLY_DATA_DIR: dir, BEAMLY_PORT: '0', BEAMLY_LAN_PORT: '0', BEAMLY_E2E: '1', BEAMLY_E2E_SITE: `http://127.0.0.1:${(site.address() as AddressInfo).port}`, BEAMLY_SPLASH_MS: '0', BEAMLY_NO_BUNDLED_BIBLES: '1', BEAMLY_NO_DEFAULT_PEXELS_KEY: '1' } as Record<string, string>;
  delete env.ELECTRON_RUN_AS_NODE;
  const exe = process.env.BEAMLY_APP_EXECUTABLE;
  const app = await electron.launch({ ...(exe ? { executablePath: exe, args: ['--lang=pt-PT'] } : { args: ['.', '--lang=pt-PT'], cwd: process.cwd() }), env, locale: 'pt-PT' });
  try {
    const find = () => app.windows().find((w) => w.url().includes('/studio/'));
    await expect.poll(() => !!find(), { timeout: 30_000 }).toBe(true);
    const studio = find()!;
    await expect(studio.getByTestId('update-popup')).toContainText('99.0.0');
    await expect(studio.locator('#boot')).toHaveCount(0, { timeout: 10_000 });
    if (process.env.BEAMLY_SHOTS) await studio.screenshot({ path: join(process.env.BEAMLY_SHOTS, 'update.png') });
    await studio.getByTestId('update-popup').getByRole('button', { name: 'Mais tarde' }).click();
    await expect(studio.getByTestId('update-popup')).toBeHidden();
    expect(asked).toEqual(['/download.php?latest=1']);
  } finally {
    await app.close();
    site.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
