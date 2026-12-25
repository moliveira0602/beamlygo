import { deflateRawSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fileEntry, isSongFile, MAX_SONG_BYTES, zipEntries } from '../src/song-pack';

/** ZIP mínimo, para controlar exatamente o que vai lá dentro. */
function zip(files: Array<[string, Buffer]>): Blob {
  const locals: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of files) {
    const n = Buffer.from(name), data = deflateRawSync(content);
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(data.length, 18); l.writeUInt32LE(content.length, 22); l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(content.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(offset, 42);
    locals.push(l, n, data); central.push(c, n); offset += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return new Blob([Buffer.concat([...locals, dir, end])]);
}

describe('pacotes de louvores', () => {
  it('lista só ficheiros de louvor e abre-os, com acentos', async () => {
    const list = await zipEntries(zip([
      ['pasta/Canção.txt', Buffer.from('Verso com ã')], ['__MACOSX/pasta/._Canção.txt', Buffer.from('lixo')],
      ['leia-me.pdf', Buffer.from('x')], ['antiga.txt', Buffer.from([0x63, 0x6f, 0x72, 0x61, 0xe7, 0xe3, 0x6f])],
    ]));
    expect(list.map((e) => e.name)).toEqual(['Canção.txt', 'antiga.txt']);
    expect(await list[0]!.read()).toBe('Verso com ã');
    expect(await list[1]!.read()).toBe('coração'); // Windows-1252
  });

  it('recusa um ficheiro que descomprime para lá do limite e um ZIP inválido', async () => {
    const [bomb] = await zipEntries(zip([['grande.txt', Buffer.alloc(MAX_SONG_BYTES + 1, 65)]]));
    await expect(bomb!.read()).rejects.toThrow('too_large');
    await expect(zipEntries(new Blob(['não é um zip']))).rejects.toThrow('bad_zip');
  });

  it('lê um ZIP feito pela ferramenta do sistema, e um com ZIP64', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'beamly-zip-'));
    try {
      mkdirSync(join(dir, 'songs'));
      writeFileSync(join(dir, 'songs', 'Um.txt'), 'primeiro\n'.repeat(50));
      execFileSync('zip', ['-qr', 'a.zip', 'songs'], { cwd: dir });
      execFileSync('zip', ['-qr', '-fz', 'b.zip', 'songs'], { cwd: dir }); // força ZIP64
      for (const f of ['a.zip', 'b.zip']) {
        const [e] = await zipEntries(new Blob([readFileSync(join(dir, f))]));
        expect(e!.name).toBe('Um.txt');
        expect(await e!.read()).toBe('primeiro\n'.repeat(50));
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('ficheiros soltos e nomes escondidos', async () => {
    expect(await fileEntry(new File(['letra'], 'A.txt')).read()).toBe('letra');
    expect(isSongFile('a/.DS_Store.txt')).toBe(false);
    expect(isSongFile('a/b.XML')).toBe(true);
  });
});
