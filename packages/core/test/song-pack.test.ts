import { deflateRawSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fileEntry, isSongFile, MAX_SONG_BYTES, songPreview, zipEntries } from '../src/song-pack';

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

  // Criados com o `zip` do macOS (`-fz` força ZIP64) e guardados: o Windows do GitHub não tem esse programa.
  it('lê um ZIP feito pela ferramenta do sistema, e um com ZIP64', async () => {
    for (const f of ['sistema.zip', 'sistema-zip64.zip']) {
      const [e] = await zipEntries(new Blob([readFileSync(new URL(`./fixtures/${f}`, import.meta.url))]));
      expect(e!.name).toBe('Um.txt');
      expect(await e!.read()).toBe('primeiro\n'.repeat(50));
    }
  });

  it('deixa de fora o que claramente não é louvor', () => {
    for (const n of ['app/LICENSE.txt', 'ui.min.js.LICENSE.txt', 'README.txt', 'node_modules/a/b.txt', 'WhatsApp Audio 2026-04-04 at 16.50.08.txt', 'robots.txt'])
      expect(isSongFile(n)).toBe(false);
    expect(isSongFile('louvores/Licença de Deus.txt')).toBe(true);
    expect(songPreview('a.txt', '[Verso 1]\nGrande é o Senhor\ne digno de louvor')).toEqual({ text: 'Grande é o Senhor / e digno de louvor', likely: true });
    expect(songPreview('b.txt', '/*! @license React */\nfunction (a) {}').likely).toBe(false);
    expect(songPreview('c.txt', 'uma só linha solta').likely).toBe(false);
    expect(songPreview('d.txt', `${'texto corrido de um documento qualquer '.repeat(5)}\n`.repeat(4)).likely).toBe(false);
    expect(songPreview('e.xml', '<?xml version="1.0"?><config/>').likely).toBe(false);
  });

  it('ficheiros soltos e nomes escondidos', async () => {
    expect(await fileEntry(new File(['letra'], 'A.txt')).read()).toBe('letra');
    expect(isSongFile('a/.DS_Store.txt')).toBe(false);
    expect(isSongFile('a/b.XML')).toBe(true);
  });
});
