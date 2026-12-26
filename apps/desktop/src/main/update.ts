/**
 * Atualização da app: pergunta ao site qual é a versão mais recente e descarrega o instalador.
 * Só se usa o ficheiro depois de o tamanho e o SHA-256 baterem certo.
 */
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export interface Update { version: string; file: string; size: number; sha256: string | null }

const VERSION = /^\d+\.\d+\.\d+$/;
const FILE = /^Beamly-\d+\.\d+\.\d+-(x64\.exe|arm64\.dmg)$/;

export function newer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number)) as [number[], number[]];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

/** A versão nova para este sistema, ou null (sem rede, resposta estranha ou já atualizada). */
export async function findUpdate(site: string, os: string, current: string, doFetch: typeof fetch = fetch): Promise<Update | null> {
  try {
    const res = await doFetch(`${site}/download.php?latest=1`, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const list = await res.json() as Array<Record<string, unknown>>;
    const found = list.find((b) => b.os === os);
    if (!found) return null;
    const { version, file, size, sha256 } = found;
    if (typeof version !== 'string' || !VERSION.test(version) || !newer(version, current)) return null;
    if (typeof file !== 'string' || !FILE.test(file) || !file.includes(version) || typeof size !== 'number') return null;
    return { version, file, size, sha256: typeof sha256 === 'string' && /^[0-9a-f]{64}$/.test(sha256) ? sha256 : null };
  } catch { return null; }
}

/** Descarrega o instalador para a pasta dada. Lança um erro, sem deixar o ficheiro, se não for o esperado. */
export async function fetchInstaller(site: string, os: string, u: Update, dir: string, doFetch: typeof fetch = fetch): Promise<string> {
  if (!u.sha256) throw new Error('no_checksum');
  const res = await doFetch(`${site}/download.php?os=${os}`, { signal: AbortSignal.timeout(20 * 60_000) });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const path = join(dir, u.file);
  const hash = createHash('sha256');
  let size = 0;
  const check = new Transform({
    transform(chunk: Buffer, _enc, done) {
      size += chunk.length;
      if (size > u.size) return done(new Error('too_large'));
      hash.update(chunk);
      done(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(res.body as never), check, createWriteStream(path));
    if (size !== u.size || hash.digest('hex') !== u.sha256) throw new Error('mismatch');
    return path;
  } catch (e) {
    await rm(path, { force: true });
    throw e;
  }
}
