import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fetchInstaller, findUpdate, newer } from '../src/main/update';

const body = Buffer.from('instalador de teste');
const sha256 = createHash('sha256').update(body).digest('hex');
const build = { os: 'windows', version: '1.2.0', file: 'Beamly-1.2.0-x64.exe', size: body.length, sha256 };
const site = (list: unknown, file = body) => (async (url: string) => new Response(url.endsWith('latest=1') ? JSON.stringify(list) : file)) as unknown as typeof fetch;
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'beamly-upd-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('atualização', () => {
  it('compara versões por números', () => {
    expect(newer('0.10.0', '0.9.9')).toBe(true);
    expect(newer('1.0.0', '1.0.0')).toBe(false);
    expect(newer('0.16.1', '0.17.0')).toBe(false);
  });

  it('só avisa de uma versão nova, para este sistema e com um nome de ficheiro esperado', async () => {
    expect(await findUpdate('s', 'windows', '1.1.0', site([build]))).toMatchObject({ version: '1.2.0' });
    expect(await findUpdate('s', 'windows', '1.2.0', site([build]))).toBeNull();
    expect(await findUpdate('s', 'mac', '1.1.0', site([build]))).toBeNull();
    expect(await findUpdate('s', 'windows', '1.1.0', site([{ ...build, file: '../x.exe' }]))).toBeNull();
    expect(await findUpdate('s', 'windows', '1.1.0', (async () => { throw new Error('offline'); }) as never)).toBeNull();
  });

  it('só entrega um ficheiro que bata certo', async () => {
    const u = (await findUpdate('s', 'windows', '1.1.0', site([build])))!;
    const path = await fetchInstaller('s', 'windows', u, dir, site([build]));
    expect(readFileSync(path)).toEqual(body);
    rmSync(path);
    for (const wrong of [Buffer.from('instalador trocado!'), Buffer.concat([body, body]), body.subarray(1)]) {
      await expect(fetchInstaller('s', 'windows', u, dir, site([build], wrong))).rejects.toThrow();
      expect(existsSync(path)).toBe(false);
    }
    await expect(fetchInstaller('s', 'windows', { ...u, sha256: null }, dir, site([build]))).rejects.toThrow('no_checksum');
  });
});
