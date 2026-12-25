/** Extrai as linhas de texto de um PDF, Word (.docx) ou .txt, tudo em memória e sem rede. */
import { inflateRawSync } from 'node:zlib';
import { extractTextItems, getDocumentProxy } from 'unpdf';
import { decodeEntities } from '@beamly/core';

export type DocumentErrorCode = 'unsupported_format' | 'unreadable' | 'no_text' | 'too_large' | 'password';
export class DocumentError extends Error { constructor(readonly code: DocumentErrorCode) { super(code); } }

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const MAX_XML_BYTES = 8 * 1024 * 1024;
const MAX_PDF_PAGES = 40;
const MAX_PDF_ITEMS = 50_000;

/** Lê UMA entrada de um ZIP pelo diretório central (o suficiente para um .docx). */
function zipEntry(zip: Buffer, name: string): Buffer | null {
  let end = -1;
  for (let i = zip.length - 22; i >= 0 && i >= zip.length - 22 - 0xffff; i--) if (zip.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) return null;
  let at = zip.readUInt32LE(end + 16);
  for (let n = zip.readUInt16LE(end + 10); n > 0 && zip.readUInt32LE(at) === 0x02014b50; n--) {
    const method = zip.readUInt16LE(at + 10), size = zip.readUInt32LE(at + 20), nameLen = zip.readUInt16LE(at + 28);
    const local = zip.readUInt32LE(at + 42);
    if (zip.toString('utf8', at + 46, at + 46 + nameLen) === name) {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + size);
      if (method === 0) return data.length > MAX_XML_BYTES ? null : data;
      return method === 8 ? inflateRawSync(data, { maxOutputLength: MAX_XML_BYTES }) : null;
    }
    at += 46 + nameLen + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return null;
}

/** Retira os blocos abre…fecha numa só passagem. Sem expressões regulares: são quadráticas com muitos blocos por fechar. */
function without(xml: string, open: string, close: string): string {
  let out = '', at = 0;
  for (;;) {
    const from = xml.indexOf(open, at);
    const to = from < 0 ? -1 : xml.indexOf(close, from + open.length);
    if (to < 0) return out + xml.slice(at);
    out += xml.slice(at, from);
    at = to + close.length;
  }
}

/** Etiquetas e texto de um XML, em tempo linear. */
function* xmlTokens(xml: string): Generator<{ text: string } | { tag: string; closing: boolean; selfClosing: boolean }> {
  let at = 0;
  while (at < xml.length) {
    const lt = xml.indexOf('<', at);
    if (lt < 0) break;
    if (lt > at) yield { text: xml.slice(at, lt) };
    const gt = xml.indexOf('>', lt + 1);
    if (gt < 0) return;
    const closing = xml[lt + 1] === '/';
    const name = /[\w:]+/y;
    name.lastIndex = lt + (closing ? 2 : 1);
    const tag = name.exec(xml)?.[0];
    if (tag) yield { tag, closing, selfClosing: xml[gt - 1] === '/' };
    at = gt + 1;
  }
  if (at < xml.length) yield { text: xml.slice(at) };
}

/** Parágrafos do Word; uma linha de tabela fica numa linha, com as células separadas por " | ". */
export function docxLines(file: Buffer): string[] {
  const xml = zipEntry(file, 'word/document.xml')?.toString('utf8');
  if (!xml) throw new DocumentError('unreadable');
  const body = without(without(xml, '<mc:Fallback>', '</mc:Fallback>'), '<w:tabs>', '</w:tabs>');
  const lines: string[] = [];
  const rows: string[][][] = []; // pilha (tabelas dentro de tabelas): linha → células → parágrafos
  let paragraph = '';
  let inText = false;
  const flush = () => {
    const cell = rows.at(-1)?.at(-1);
    for (const l of paragraph.split('\n')) (cell ?? lines).push(l);
    paragraph = '';
  };
  for (const token of xmlTokens(body)) {
    if ('text' in token) { if (inText) paragraph += decodeEntities(token.text); continue; }
    const { tag, closing, selfClosing } = token;
    if (tag === 'w:t') inText = !closing && !selfClosing;
    else if (tag === 'w:tab') paragraph += ' | ';
    else if (tag === 'w:br' || tag === 'w:cr') paragraph += '\n';
    else if (tag === 'w:p' && (closing || selfClosing)) flush();
    else if (tag === 'w:tr' && !closing && !selfClosing) rows.push([]);
    else if (tag === 'w:tc' && !closing && !selfClosing) rows.at(-1)?.push([]);
    else if (tag === 'w:tr' && closing) {
      const cells = (rows.pop() ?? []).map((c) => c.filter((p) => p.trim()));
      const target = rows.at(-1)?.at(-1) ?? lines;
      target.push(cells.map((c) => c[0] ?? '').filter(Boolean).join(' | '));
      for (const c of cells) target.push(...c.slice(1)); // lista dentro de uma célula: uma linha por parágrafo
    }
  }
  return lines;
}

/** PDF: junta os fragmentos que estão à mesma altura; um grande espaço horizontal é uma coluna (" | "). */
export async function pdfLines(file: Buffer): Promise<string[]> {
  let pages;
  try {
    const pdf = await getDocumentProxy(new Uint8Array(file), { verbosity: 0 });
    if (pdf.numPages > MAX_PDF_PAGES) throw new DocumentError('too_large');
    pages = (await extractTextItems(pdf)).items;
    if (pages.reduce((n, p) => n + p.length, 0) > MAX_PDF_ITEMS) throw new DocumentError('too_large');
  } catch (e) {
    if (e instanceof DocumentError) throw e;
    throw new DocumentError((e as Error).name === 'PasswordException' ? 'password' : 'unreadable');
  }
  const lines: string[] = [];
  for (const items of pages) {
    const rows: Array<{ y: number; items: typeof items }> = [];
    // ordenados por altura, um fragmento só pode juntar-se à última linha aberta
    for (const it of items.filter((i) => i.str.trim()).sort((a, b) => b.y - a.y)) {
      const row = rows.at(-1);
      if (row && Math.abs(row.y - it.y) <= Math.max(2, it.fontSize * 0.35)) row.items.push(it);
      else rows.push({ y: it.y, items: [it] });
    }
    for (const row of rows.sort((a, b) => b.y - a.y)) {
      let line = '';
      let right = 0;
      for (const it of row.items.sort((a, b) => a.x - b.x)) {
        const gap = it.x - right;
        if (line) line += gap > it.fontSize * 2.5 ? ' | ' : gap > it.fontSize * 0.15 ? ' ' : '';
        line += it.str;
        right = it.x + it.width;
      }
      lines.push(line);
    }
  }
  return lines;
}

/** Decide pelo CONTEÚDO (a extensão pode mentir). */
export async function documentLines(file: Buffer): Promise<string[]> {
  if (file.length > MAX_DOCUMENT_BYTES) throw new DocumentError('too_large');
  let lines: string[];
  if (file.subarray(0, 5).toString('latin1') === '%PDF-') lines = await pdfLines(file);
  else if (file.length > 22 && file.readUInt32LE(0) === 0x04034b50) {
    try { lines = docxLines(file); } catch { throw new DocumentError('unreadable'); }
  } else {
    // o .doc antigo e outros binários têm bytes nulos; texto simples não
    if (file.includes(0)) throw new DocumentError('unsupported_format');
    const utf8 = file.toString('utf8');
    lines = (utf8.includes('\uFFFD') ? file.toString('latin1') : utf8.replace(/^\uFEFF/, '')).split(/\r?\n/);
  }
  if (!lines.some((l) => /\p{L}/u.test(l))) throw new DocumentError('no_text');
  return lines;
}
