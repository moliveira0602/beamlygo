import { describe, expect, it } from 'vitest';
import { normalizeText, searchDocs, type SearchDoc } from '../src/index';

const d = (id: string, title: string, body?: string, kind: SearchDoc['kind'] = 'song'): SearchDoc => ({ id, kind, title, ...(body ? { body } : {}) });
const ids = (docs: SearchDoc[], q: string, limit?: number) => searchDocs(docs, q, limit).map((h) => h.doc.id);

describe('Quick Find (pesquisa pura)', () => {
  it('normaliza acentos e maiúsculas', () => {
    expect(normalizeText('  JOÃO   3:16 ')).toBe('joao 3:16');
    expect(normalizeText('Coração Ação')).toBe('coracao acao');
  });
  it('encontra sem acentos e sem maiúsculas', () => {
    const docs = [d('a', 'Grandes coisas'), d('b', 'João 3:16', undefined, 'verse')];
    expect(ids(docs, 'joao')).toEqual(['b']);
    expect(ids(docs, 'GRANDES')).toEqual(['a']);
  });
  it('consulta vazia não devolve nada', () => { expect(ids([d('a', 'x')], '   ')).toEqual([]); });
  it('início de palavra ganha ao meio de palavra; título ganha ao corpo', () => {
    const docs = [d('mid', 'Reconstrução'), d('pre', 'Construção da casa'), d('body', 'Outra', 'a construção continua')];
    expect(ids(docs, 'constr')).toEqual(['pre', 'mid', 'body']);
  });
  it('todas as palavras têm de existir (E), em qualquer ordem', () => {
    const docs = [d('a', 'Santo Santo Santo', 'Santo é o Senhor Deus todo poderoso'), d('b', 'Santo', 'outra letra')];
    expect(ids(docs, 'santo poderoso')).toEqual(['a']);
    expect(ids(docs, 'poderoso santo')).toEqual(['a']);
    expect(ids(docs, 'santo inexistente')).toEqual([]);
  });
  it('acha músicas por fragmento da letra e devolve um excerto', () => {
    const body = 'Estrofe um\nSenhor, eu levanto as minhas mãos\ne louvo o teu nome';
    const [h] = searchDocs([d('m', 'Minha canção', body)], 'levanto as minhas');
    expect(h!.doc.id).toBe('m');
    expect(h!.snippet).toContain('levanto as minhas');
    expect(h!.snippet).not.toContain('\n');
  });
  it('sem excerto quando o título já responde', () => {
    expect(searchDocs([d('a', 'Aleluia', 'aleluia aleluia')], 'aleluia')[0]!.snippet).toBeNull();
  });
  it('fragmento contíguo da letra pesa mais que palavras soltas', () => {
    // sem a bonificação, o empate resolvia-se por ordem alfabética do título e 'A' ficaria à frente
    const docs = [d('soltos', 'A', 'amor e grande fogo'), d('juntos', 'Z', 'fogo amor grande')];
    expect(ids(docs, 'amor grande')).toEqual(['juntos', 'soltos']);
  });
  it('respeita o limite', () => {
    const docs = Array.from({ length: 50 }, (_, i) => d(`i${i}`, `Louvor ${i}`));
    expect(ids(docs, 'louvor', 5)).toHaveLength(5);
  });
  it('é rápido com milhares de documentos (referência, não garantia)', () => {
    const docs = Array.from({ length: 5000 }, (_, i) => d(`s${i}`, `Slide ${i}`, `linha ${i} do louvor número ${i % 97} com texto de exemplo para a pesquisa`));
    const t0 = performance.now();
    const r = searchDocs(docs, 'louvor 42');
    const ms = performance.now() - t0;
    expect(r.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(500);
  });
});
