import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startLocalServer, type LocalServer } from '../src/index';

let dir: string; let srv: LocalServer; let op: string;
const api = (path: string, init: RequestInit & { token?: string } = {}) => {
  const { token = op, ...rest } = init;
  const type = rest.body instanceof Uint8Array ? 'application/octet-stream' : 'application/json';
  return fetch(srv.url + path, { ...rest, headers: { authorization: `Bearer ${token}`, ...(rest.body ? { 'content-type': type } : {}) } });
};
const json = (b: unknown) => JSON.stringify(b);
const post = (path: string, body: unknown) => api(path, { method: 'POST', body: body instanceof Uint8Array ? (body as BodyInit) : json(body) });

/** .docx mínimo: ZIP com uma só entrada comprimida (chega para o leitor, que usa o diretório central). */
function docx(body: string): Buffer {
  const name = Buffer.from('word/document.xml');
  const raw = Buffer.from(`<w:document><w:body>${body}</w:body></w:document>`);
  const data = deflateRawSync(raw);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + name.length, 12); end.writeUInt32LE(30 + name.length + data.length, 16);
  return Buffer.concat([local, name, data, central, name, end]);
}
const p = (t: string) => `<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
const tr = (...cells: string[][]) => `<w:tr>${cells.map((c) => `<w:tc>${c.map(p).join('')}</w:tc>`).join('')}</w:tr>`;

/** PDF de uma página com uma linha por entrada [x, texto]. */
function pdf(rows: Array<Array<[number, string]>>): Buffer {
  const esc = (s: string) => s.replace(/[\\()]/g, '\\$&');
  const stream = rows.map((cells, i) => cells.map(([x, t]) => `BT /F1 12 Tf ${x} ${760 - i * 20} Td (${esc(t)}) Tj ET`).join('\n')).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}

const BIBLE = `<XMLBIBLE biblename="Teste"><INFORMATION><title>Teste PT</title><identifier>TPT</identifier><language>por</language></INFORMATION>`
  + `<BIBLEBOOK bnumber="19"><CHAPTER cnumber="100"><VERS vnumber="1">Celebrai com júbilo ao Senhor</VERS></CHAPTER></BIBLEBOOK></XMLBIBLE>`;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'beamly-program-'));
  srv = await startLocalServer({ dataDir: dir, version: 'test' });
  op = srv.issueDevice('operator', 'Studio').token;
});
afterEach(async () => { await srv.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }); });

type Item = { kind: string; text: string; songTitle?: string | null; found?: boolean };
type Draft = { title: string; moments: Array<{ kind: string; title: string; responsible: string; plannedSeconds: number; notes: string; items: Item[] }>; ignored: string[]; error?: string };
const parse = async (body: unknown, query = '') => { const r = await post(`/api/program/parse${query}`, body); return { status: r.status, body: (await r.json()) as Draft }; };

describe('importação da programação (servidor)', () => {
  it('lê um Word com tabela e listas dentro de células', async () => {
    const file = docx(p('Culto de domingo') + `<w:tbl>${tr(['19:00'], ['Boas-vindas'], ['Pr. João'])}${tr(['19:10'], ['Louvor'], ['Grande é o Senhor', 'Santo &amp; fiel'])}</w:tbl>` + p('Encerramento'));
    const { status, body } = await parse(file);
    expect(status).toBe(200);
    expect(body.title).toBe('Culto de domingo');
    expect(body.moments.map((m) => m.kind)).toEqual(['welcome', 'worship', 'closing']);
    expect(body.moments[0]).toMatchObject({ responsible: 'Pr. João', plannedSeconds: 600 });
    expect(body.moments[1]!.items.map((i) => i.text)).toEqual(['Grande é o Senhor', 'Santo & fiel']);
  });

  it('lê um PDF, incluindo colunas e acentos', async () => {
    const { status, body } = await parse(pdf([[[60, 'Culto de domingo']], [[60, '19:00'], [130, 'Boas-vindas'], [400, 'Pr. João']], [[60, 'Louvor']], [[80, 'Graça sem fim']], [[60, 'Pregação: A fé que permanece']]]));
    expect(status).toBe(200);
    expect(body.moments.map((m) => m.kind)).toEqual(['welcome', 'worship', 'sermon']);
    expect(body.moments[0]!.responsible).toBe('Pr. João');
    expect(body.moments[1]!.items).toEqual([{ kind: 'song', text: 'Graça sem fim', songTitle: null }]);
  });

  it('recusa o que não consegue ler, sem gravar nada', async () => {
    expect((await parse(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0]))).body.error).toBe('unsupported_format'); // .doc antigo
    expect((await parse(Buffer.from('%PDF-1.4 lixo'))).body.error).toBe('unreadable');
    expect((await parse(pdf([]))).body.error).toBe('no_text'); // como um PDF digitalizado
    expect((await parse(docx(''))).body.error).toBe('no_text');
    expect(srv.db.listServices()).toEqual([]);
  });

  it('um .docx com milhares de etiquetas por fechar não bloqueia o servidor', async () => {
    const started = Date.now();
    for (const bad of ['<mc:Fallback>'.repeat(200_000), '<w:tabs>'.repeat(200_000), '<' + 'a'.repeat(2_000_000)]) await parse(docx(p('Culto') + bad));
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it('marca o que existe na biblioteca e na Bíblia, e cria o culto só quando se pede', async () => {
    const i = (await (await post('/api/bible/inspect', { content: BIBLE })).json()) as { token: string; meta: { name: string; abbreviation: string; language: string } };
    const t = ((await (await post('/api/bible/import', { token: i.token, ...i.meta, source: undefined, hint: undefined, license: 'public-domain', declared: true })).json()) as { id: string }).id;
    await post('/api/songs', { title: 'Grande é o Senhor', sections: [{ id: 's1', kind: 'verse', label: 'Verso 1', text: 'linha um\nlinha dois' }], arrangements: [] });

    const { body } = await parse({ text: 'Louvor - 10 min\ngrande e o senhor - Autor\nDesconhecido\nLeitura: Salmo 100:1\nLeitura: João 3:16' }, `?t=${t}`);
    expect(body.moments[0]!.items).toEqual([
      { kind: 'song', text: 'grande e o senhor - Autor', songTitle: 'Grande é o Senhor' },
      { kind: 'song', text: 'Desconhecido', songTitle: null },
      { kind: 'verse', text: 'Salmos 100:1', found: true },
      { kind: 'verse', text: 'João 3:16', found: false },
    ]);
    expect(srv.db.listServices()).toEqual([]);

    const r = await post('/api/program/create', { name: 'Domingo', translation: t, moments: body.moments });
    expect(r.status).toBe(201);
    const { service, report } = (await r.json()) as { service: { id: string }; report: unknown };
    expect(report).toEqual({ songsFound: 1, songsMissing: 1, versesMissing: 1, slides: 4 });
    const moments = srv.db.listMoments(service.id);
    expect(moments).toMatchObject([{ kind: 'worship', plannedSeconds: 600 }]);
    const slides = srv.db.listSlides(service.id);
    expect(slides.every((s) => s.momentId === moments[0]!.id)).toBe(true);
    expect(slides.map((s) => s.content.text)).toEqual(['linha um\nlinha dois', 'Desconhecido', 'Celebrai com júbilo ao Senhor', 'João 3:16']);
  });

  it('pedido inválido não deixa um culto a meio; só o operador importa', async () => {
    const moment = { kind: 'worship', title: 'Louvor', items: [] };
    expect((await post('/api/program/create', { name: 'X', moments: [moment, { ...moment, title: '' }] })).status).toBe(400);
    expect((await post('/api/program/create', { name: 'X', translation: 'nao-existe', moments: [moment] })).status).toBe(404);
    expect(srv.db.listServices()).toEqual([]);
    const remote = srv.issueDevice('remote', 'Telemóvel').token;
    expect((await api('/api/program/parse', { method: 'POST', token: remote, body: json({ text: 'Louvor' }) })).status).toBe(403);
    expect((await api('/api/program/create', { method: 'POST', token: remote, body: json({ name: 'X', moments: [moment] }) })).status).toBe(403);
  });
});
