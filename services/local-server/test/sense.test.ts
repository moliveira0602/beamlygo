import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startLocalServer, type LocalServer } from '../src/index';

let dir: string; let srv: LocalServer; let op: string;
const api = (path: string, init: RequestInit & { token?: string } = {}) => {
  const { token = op, ...rest } = init;
  return fetch(srv.url + path, { ...rest, headers: { authorization: `Bearer ${token}`, ...(rest.body ? { 'content-type': 'application/json' } : {}) } });
};
const json = (b: unknown) => JSON.stringify(b);

const BIBLE = `<XMLBIBLE biblename="Teste"><INFORMATION><title>Teste PT</title><identifier>TPT</identifier><language>por</language></INFORMATION>`
  + `<BIBLEBOOK bnumber="43"><CHAPTER cnumber="3"><VERS vnumber="16">Porque Deus amou o mundo de tal maneira</VERS><VERS vnumber="17">Porque Deus enviou o seu Filho</VERS></CHAPTER></BIBLEBOOK>`
  + `<BIBLEBOOK bnumber="45"><CHAPTER cnumber="8"><VERS vnumber="28">Sabemos que todas as coisas contribuem</VERS><VERS vnumber="31">Se Deus é por nós</VERS></CHAPTER></BIBLEBOOK></XMLBIBLE>`;

let bibleId = '';
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'beamly-sense-'));
  srv = await startLocalServer({ dataDir: dir, version: 'test' });
  op = srv.issueDevice('operator', 'Studio').token;
  const i = (await (await api('/api/bible/inspect', { method: 'POST', body: json({ content: BIBLE }) })).json()) as { token: string; meta: { name: string; abbreviation: string; language: string } };
  const r = await api('/api/bible/import', { method: 'POST', body: json({ token: i.token, name: i.meta.name, abbreviation: i.meta.abbreviation, language: i.meta.language, license: 'public-domain', declared: true }) });
  bibleId = ((await r.json()) as { id: string }).id;
});
afterEach(async () => { await srv.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }); });

type Hit = { label: string; heard: string; confidence: string; found: boolean; verses: number; preview: string; reasons: string[] };
const detect = async (text: string, extra: Record<string, unknown> = {}) => {
  const r = await api('/api/sense/detect', { method: 'POST', body: json({ text, translations: [bibleId], locale: 'pt-BR', ...extra }) });
  return { status: r.status, body: (await r.json()) as { hits?: Hit[]; error?: string } };
};

describe('Beamly Sense (servidor)', () => {
  it('encontra a passagem dita, confirma-a na tradução e devolve uma pré-visualização', async () => {
    const { status, body } = await detect('abram a Bíblia em João capítulo três versículo dezasseis');
    expect(status).toBe(200);
    expect(body.hits).toHaveLength(1);
    expect(body.hits![0]).toMatchObject({ label: 'João 3:16', confidence: 'high', found: true, verses: 1 });
    expect(body.hits![0]!.preview).toContain('Deus amou o mundo');
    expect(body.hits![0]!.heard).toBe('João capítulo três versículo dezasseis');
  });

  it('sem referência, encontra o versículo pelas palavras ditas', async () => {
    const m = async (text: string) => ((await detect(text)).body as unknown as { matches: Array<{ label: string }> }).matches.map((x) => x.label);
    expect(await m('deus amou o mundo')).toEqual(['João 3:16']);
    expect(await m('linha anterior\nse deus é por nós')).toEqual(['Romanos 8:31']);
    expect(await m('palavras que não existem')).toEqual([]);
    expect(await m('João 3:16')).toEqual([]); // com referência, não há pesquisa por palavras
  });

  it('várias referências, por ordem, com intervalos e listas', async () => {
    const { body } = await detect('primeiro, João 3:16 a 17, depois Romanos oito versículos vinte e oito e trinta e um');
    expect(body.hits!.map((h) => [h.label, h.verses])).toEqual([['João 3:16–17', 2], ['Romanos 8:28,31', 2]]);
  });

  it('NUNCA inventa: o que a tradução não tem fica "baixa" e não encontrado', async () => {
    const { body } = await detect('Isaías capítulo 53 versículo 5 e João 3:99');
    expect(body.hits).toHaveLength(2);
    for (const h of body.hits!) expect(h).toMatchObject({ found: false, confidence: 'low', verses: 0, preview: '' });
  });

  it('fala corrente não dá propostas; texto vazio também não', async () => {
    expect((await detect('hoje o culto começa às dezanove horas')).body.hits).toEqual([]);
    expect((await detect('')).body.hits).toEqual([]);
  });

  it('valida o pedido: tradução desconhecida, texto demasiado grande, corpo inválido', async () => {
    expect((await detect('João 3:16', { translations: ['nao-existe'] })).status).toBe(404);
    expect((await detect('x'.repeat(20_001))).status).toBe(400);
    expect((await api('/api/sense/detect', { method: 'POST', body: json({ text: 'João 3:16' }) })).status).toBe(400);
    expect((await api('/api/sense/detect', { method: 'POST', body: json({ text: 'João 3:16', translations: [] }) })).status).toBe(400);
  });

  it('só o operador: o telemóvel, o palco e quem não tem sessão são recusados', async () => {
    const body = json({ text: 'João 3:16', translations: [bibleId] });
    for (const role of ['remote', 'stage'] as const) {
      const t = srv.issueDevice(role, 'x').token;
      expect((await api('/api/sense/detect', { method: 'POST', token: t, body })).status, role).toBeGreaterThanOrEqual(401);
    }
    expect((await fetch(srv.url + '/api/sense/detect', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status).toBe(401);
  });

  it('a transcrição não fica guardada em lado nenhum', async () => {
    await detect('a senha secreta do wifi é bananas-azuis, e João 3:16');
    const { readdirSync, readFileSync, statSync } = await import('node:fs');
    const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
    for (const f of walk(dir)) expect(readFileSync(f).includes('bananas-azuis'), f).toBe(false);
  });
});
