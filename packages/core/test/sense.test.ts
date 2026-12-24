import { describe, expect, it } from 'vitest';
import { detectReferences, formatReference } from '../src';

const one = (text: string) => {
  const r = detectReferences(text);
  expect(r, text).toHaveLength(1);
  return r[0]!;
};
const label = (text: string) => formatReference(one(text).ref, 'pt-BR');

describe('Beamly Sense — referências ditas em voz alta', () => {
  it('lê "João três dezasseis" (ou dezesseis) e "João 3:16"', () => {
    expect(label('abram em João três dezasseis')).toBe('João 3:16');
    expect(label('abram em João três dezesseis')).toBe('João 3:16');
    expect(label('abram em João 3:16')).toBe('João 3:16');
    expect(label('João 3,16')).toBe('João 3:16');
  });

  it('com as palavras "capítulo" e "versículo" a confiança é alta; sem elas, média', () => {
    expect(one('Romanos capítulo oito versículo vinte e oito').confidence).toBe('high');
    expect(one('Romanos 8:28').confidence).toBe('high');
    expect(one('Romanos oito vinte e oito').confidence).toBe('medium');
    expect(label('Romanos capítulo oito versículo vinte e oito')).toBe('Romanos 8:28');
  });

  it('números compostos: vinte e três, cento e dezanove, cento e cinquenta', () => {
    expect(label('Salmos capítulo vinte e três versículo quatro')).toBe('Salmos 23:4');
    expect(label('Salmo cento e dezanove versículo cento e cinco')).toBe('Salmos 119:105');
    expect(label('Salmos cento e cinquenta versículo seis')).toBe('Salmos 150:6');
  });

  it('livros numerados: "primeira de Coríntios", "segundo Timóteo", "1 João", "terceira de João"', () => {
    expect(label('primeira de Coríntios treze quatro a sete')).toBe('1 Coríntios 13:4–7');
    expect(label('Primeira Carta aos Coríntios capítulo 13 versículo 4')).toBe('1 Coríntios 13:4');
    expect(label('segunda a Timóteo três dezasseis')).toBe('2 Timóteo 3:16');
    expect(label('segundo Timóteo 3:16')).toBe('2 Timóteo 3:16');
    expect(label('1 João 4:8')).toBe('1 João 4:8');
    expect(detectReferences('terceira de João versículo 2')).toHaveLength(0); // sem capítulo não há referência
    expect(label('terceira de João capítulo 1 versículo 2')).toBe('3 João 1:2');
    expect(one('primeira de Coríntios treze quatro').reasons).toContain('ordinal');
  });

  it('"primeiro" colado ao livro é ordinal; com pausa (vírgula) já não', () => {
    expect(label('primeiro João 3:16')).toBe('1 João 3:16'); // ambíguo de propósito: a tradução instalada decide se existe
    expect(label('primeiro, João 3:16')).toBe('João 3:16');
    expect(label('primeiro. João 3:16')).toBe('João 3:16');
  });

  it('"Evangelho segundo João" é o Evangelho, não 2 João', () => {
    expect(label('Evangelho segundo João capítulo três versículo dezasseis')).toBe('João 3:16');
  });

  it('livros que só existem numerados ficam ambíguos e não são propostos', () => {
    expect(detectReferences('Pedro capítulo 1 versículo 3')).toHaveLength(0);
    expect(detectReferences('Reis 2 3')).toHaveLength(0);
    expect(detectReferences('Coríntios 13 4')).toHaveLength(0);
  });

  it('intervalos e listas de versículos', () => {
    expect(label('Mateus capítulo cinco versículos um ao doze')).toBe('Mateus 5:1–12');
    expect(label('Mateus 5 1 até ao 12')).toBe('Mateus 5:1–12');
    expect(label('Mateus 5:1-12')).toBe('Mateus 5:1–12');
    expect(label('Romanos oito versículos vinte e oito e trinta e um')).toBe('Romanos 8:28,31');
    expect(one('Romanos oito versículos vinte e oito e trinta e um').reasons).toContain('list');
  });

  it('só o capítulo: Salmos é média, outros livros baixa (a menos que se diga "capítulo")', () => {
    expect(one('vamos ler o Salmo vinte e três').confidence).toBe('medium');
    expect(label('vamos ler o Salmo vinte e três')).toBe('Salmos 23');
    expect(one('Isaías 53').confidence).toBe('low');
    expect(one('Isaías capítulo 53').confidence).toBe('medium');
    expect(one('Isaías capítulo 53').reasons).toEqual(['chapter_only']);
  });

  it('várias referências na mesma frase, por ordem, e repetidas contam uma vez', () => {
    const r = detectReferences('Em Gênesis 1:1 e depois em João 1:1, lembrem-se de Gênesis 1:1');
    expect(r.map((x) => formatReference(x.ref, 'pt-BR'))).toEqual(['Gênesis 1:1', 'João 1:1']);
  });

  it('o trecho ouvido e a posição apontam para o texto original', () => {
    const text = 'Irmãos, abram em Efésios capítulo dois versículo oito, por favor';
    const c = one(text);
    expect(text.slice(c.start, c.end)).toBe(c.heard);
    expect(c.heard).toBe('Efésios capítulo dois versículo oito');
  });

  it('nomes em pt-PT e Jó só com acento', () => {
    expect(label('Génesis 1:1')).toBe('Gênesis 1:1');
    expect(label('Cântico dos Cânticos capítulo 2 versículo 4')).toBe('Cantares 2:4');
    expect(label('Jó 1:21')).toBe('Jó 1:21');
    expect(detectReferences('Jo 3:16')).toHaveLength(0); // abreviaturas não valem na fala
  });

  it('fala corrente não produz referências falsas', () => {
    for (const s of [
      'Hoje vamos ter o culto às dezanove horas, sejam todos bem-vindos',
      'A oferta de domingo foi de 150 reais, em 3 envelopes',
      'os atos de hoje são dois e o louvor dura trinta minutos',
      'ex de 3 a 5, de 10 a 12',
      'João disse que chegava às oito',
      'Tiago e Marcos trouxeram vinte cadeiras',
      '',
      '   ',
    ]) expect(detectReferences(s), s).toEqual([]);
  });

  it('valores fora dos limites são recusados (capítulo 151, versículo 177, 0, intervalo ao contrário)', () => {
    expect(detectReferences('Salmos 151:1')).toHaveLength(0);
    expect(one('Salmos 23:177').confidence).not.toBe('high'); // versículo > 176: sem versículo válido, fica só o capítulo
    expect(label('Salmos 23:177')).toBe('Salmos 23');
    expect(detectReferences('João 0:1')).toHaveLength(0);
    expect(label('João 3:16 a 4')).toBe('João 3:16'); // intervalo ao contrário é ignorado
  });

  it('aguenta textos enormes sem rebentar', () => {
    const big = 'bom dia irmãos '.repeat(50_000) + 'João 3:16';
    expect(detectReferences(big)).toHaveLength(0); // corta a 20 000 caracteres: nunca bloqueia o servidor
    const mid = 'bom dia '.repeat(1000) + 'João 3:16';
    expect(detectReferences(mid)).toHaveLength(1);
  });

  it('idiomas extra são opcionais: inglês só quando pedido', () => {
    expect(detectReferences('John 3:16')).toHaveLength(0);
    expect(detectReferences('John 3:16', { locales: ['en'] })).toHaveLength(1);
  });
});
