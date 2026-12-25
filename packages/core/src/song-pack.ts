import { stripChords } from './chords';
import { parseSongFile } from './songs';

/**
 * Listar e abrir louvores de um ZIP (ou de ficheiros soltos) sem carregar o pacote inteiro em memória.
 * Só lê o índice; cada ficheiro é descomprimido quando é escolhido, com limite de tamanho.
 */
export const MAX_SONG_BYTES = 200_000;

export interface PackEntry { name: string; path: string; read(): Promise<string> }

/** Nomes que vêm em pastas de programas e do telemóvel e nunca são louvores. */
const NOT_A_SONG = /(^|\/)(\.|__MACOSX\/|node_modules\/)|\.licen[sc]e(\.(txt|text))?$|(^|\/)(readme|licen[sc]e|changelog|copying|notice|authors|contributing|robots|requirements|cmakelists|third[-_ ]?party[^/]*)\.(txt|text|xml|md)$|(^|\/)whatsapp (audio|image|video|ptt)[^/]*$/i;
export const isSongFile = (path: string) => /\.(xml|txt|text)$/i.test(path) && !NOT_A_SONG.test(path);

const CODE = /permission is hereby granted|@license|@preserve|spdx-license|gnu general public|apache license|<!doctype|<html|<script|function\s*\(|=>\s*\{|^\s*(import|const|var)\s.+[;=]|^\s*[{[]\s*"/im;

/** Primeiras linhas da letra e se o conteúdo parece mesmo um louvor. É uma ajuda à escolha, não uma proibição. */
export function songPreview(name: string, content: string): { text: string; likely: boolean } {
  const lines = content.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  try {
    const song = parseSongFile(name, content);
    const text = stripChords(song.sections[0]!.text).split('\n').filter(Boolean).slice(0, 2).join(' / ').slice(0, 140);
    const xml = song.source === 'OpenLyrics';
    const prose = !xml && (CODE.test(content) || content.includes('\0') || lines.length < 2 || lines.length > 300 || lines.join('').length / lines.length > 80);
    return { text, likely: !prose };
  } catch {
    return { text: (lines[0] ?? '').slice(0, 140), likely: false };
  }
}

/** UTF-8; se não for válido (exportações antigas do Windows), Windows-1252. */
export function decodeSong(bytes: Uint8Array): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('windows-1252').decode(bytes); }
}

export function fileEntry(file: Blob & { name: string; webkitRelativePath?: string }): PackEntry {
  return {
    name: file.name, path: file.webkitRelativePath || file.name,
    read: async () => {
      if (file.size > MAX_SONG_BYTES) throw new Error('too_large');
      return decodeSong(new Uint8Array(await file.arrayBuffer()));
    },
  };
}

const bytesAt = async (blob: Blob, from: number, length: number) => new DataView(await blob.slice(from, from + length).arrayBuffer());
const u64 = (v: DataView, at: number) => Number(v.getBigUint64(at, true));

async function inflate(data: Blob): Promise<Uint8Array> {
  const reader = data.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_SONG_BYTES) { await reader.cancel(); throw new Error('too_large'); }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/** Índice de um ZIP (incluindo ZIP64, para pacotes com mais de 65 535 ficheiros). Lança `bad_zip`. */
export async function zipEntries(zip: Blob): Promise<PackEntry[]> {
  const bad = () => new Error('bad_zip');
  const tailFrom = Math.max(0, zip.size - 22 - 0xffff);
  const tail = await bytesAt(zip, tailFrom, zip.size - tailFrom);
  let end = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw bad();
  let count = tail.getUint16(end + 10, true), size = tail.getUint32(end + 12, true), start = tail.getUint32(end + 16, true);
  if (count === 0xffff || size === 0xffffffff || start === 0xffffffff) {
    const locator = await bytesAt(zip, tailFrom + end - 20, 20);
    if (locator.getUint32(0, true) !== 0x07064b50) throw bad();
    const record = await bytesAt(zip, u64(locator, 8), 56);
    if (record.getUint32(0, true) !== 0x06064b50) throw bad();
    count = u64(record, 32); size = u64(record, 40); start = u64(record, 48);
  }
  if (size > 64 * 1024 * 1024) throw bad();
  const dir = await bytesAt(zip, start, size);
  const out: PackEntry[] = [];
  for (let at = 0, n = 0; n < count && at + 46 <= dir.byteLength && dir.getUint32(at, true) === 0x02014b50; n++) {
    const flags = dir.getUint16(at + 8, true), method = dir.getUint16(at + 10, true);
    let packed = dir.getUint32(at + 20, true);
    const plain = dir.getUint32(at + 24, true);
    const nameLen = dir.getUint16(at + 28, true), extraLen = dir.getUint16(at + 30, true), commentLen = dir.getUint16(at + 32, true);
    let local = dir.getUint32(at + 42, true);
    const path = new TextDecoder().decode(new Uint8Array(dir.buffer, at + 46, nameLen));
    // campo extra ZIP64: só traz os valores que não couberam, por esta ordem
    for (let x = at + 46 + nameLen; x + 4 <= at + 46 + nameLen + extraLen; x += 4 + dir.getUint16(x + 2, true)) {
      if (dir.getUint16(x, true) !== 1) continue;
      let p = x + 4;
      if (plain === 0xffffffff) p += 8;
      if (packed === 0xffffffff) { packed = u64(dir, p); p += 8; }
      if (local === 0xffffffff) local = u64(dir, p);
    }
    at += 46 + nameLen + extraLen + commentLen;
    if (flags & 1 || (method !== 0 && method !== 8) || !isSongFile(path)) continue;
    const offset = local, length = packed;
    out.push({
      name: path.slice(path.lastIndexOf('/') + 1), path,
      read: async () => {
        const head = await bytesAt(zip, offset, 30);
        if (head.getUint32(0, true) !== 0x04034b50) throw bad();
        const data = zip.slice(offset + 30 + head.getUint16(26, true) + head.getUint16(28, true)).slice(0, length);
        if (method === 0 && length > MAX_SONG_BYTES) throw new Error('too_large');
        return decodeSong(method === 8 ? await inflate(data) : new Uint8Array(await data.arrayBuffer()));
      },
    });
  }
  return out;
}
