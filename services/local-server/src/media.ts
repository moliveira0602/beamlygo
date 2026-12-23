import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SIGNATURES: Array<{ mime: string; ext: string; test: (b: Buffer) => boolean }> = [
  { mime: 'image/png', ext: 'png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/jpeg', ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/gif', ext: 'gif', test: (b) => b.subarray(0, 4).toString('latin1') === 'GIF8' },
  { mime: 'image/webp', ext: 'webp', test: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  { mime: 'video/mp4', ext: 'mp4', test: (b) => b.subarray(4, 8).toString('latin1') === 'ftyp' },
  { mime: 'video/webm', ext: 'webm', test: (b) => b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) },
];

/** Identifica o tipo pelos bytes (não confia no Content-Type nem na extensão). SVG é recusado (pode conter scripts). */
export function sniffMime(buf: Buffer): { mime: string; ext: string } | null {
  const hit = SIGNATURES.find((s) => s.test(buf));
  return hit ? { mime: hit.mime, ext: hit.ext } : null;
}

export class MediaStore {
  constructor(private readonly root: string) { mkdirSync(root, { recursive: true }); }

  pathFor(hash: string): string {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error('invalid_hash');
    return join(this.root, hash.slice(0, 2), hash);
  }

  /** Guarda por hash (deduplica) com escrita atómica (temp + rename). */
  put(buf: Buffer): { hash: string; mime: string; size: number } {
    const type = sniffMime(buf);
    if (!type) throw new Error('unsupported_media');
    const hash = createHash('sha256').update(buf).digest('hex');
    const target = this.pathFor(hash);
    if (!existsSync(target)) {
      mkdirSync(join(this.root, hash.slice(0, 2)), { recursive: true });
      const tmp = `${target}.${randomBytes(4).toString('hex')}.tmp`;
      try {
        writeFileSync(tmp, buf);
        renameSync(tmp, target);
      } catch (e) {
        rmSync(tmp, { force: true });
        throw e;
      }
    }
    return { hash, mime: type.mime, size: buf.length };
  }

  /**
   * Estado do ficheiro. Rápido: existe e tem o tamanho registado. Profundo: recalcula o SHA-256
   * (o nome do ficheiro É o hash, logo qualquer alteração ou corrupção é detetada).
   */
  async verify(hash: string, expectedSize: number | null, deep: boolean): Promise<'ok' | 'missing' | 'corrupt'> {
    let path: string;
    try { path = this.pathFor(hash); } catch { return 'missing'; }
    if (!existsSync(path)) return 'missing';
    if (expectedSize !== null && statSync(path).size !== expectedSize) return 'corrupt';
    if (!deep) return 'ok';
    const h = createHash('sha256');
    try {
      for await (const chunk of createReadStream(path)) h.update(chunk as Buffer);
    } catch { return 'missing'; }
    return h.digest('hex') === hash ? 'ok' : 'corrupt';
  }

  has(hash: string): boolean {
    try { return existsSync(this.pathFor(hash)); } catch { return false; }
  }
  size(hash: string): number { return statSync(this.pathFor(hash)).size; }
  stream(hash: string, range?: { start: number; end: number }) { return createReadStream(this.pathFor(hash), range); }
}
