import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { parseBibleFile } from '@beamly/core';
import { openLpToBeamlyJson, OpenLpError } from '../src/main/openlp';

/** Bíblia SINTÉTICA no esquema do OpenLP (nunca texto com direitos de autor nos testes). */
function fake(opts: { drop?: string; empty?: boolean } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE metadata (key VARCHAR(255) PRIMARY KEY, value VARCHAR(255));
    CREATE TABLE book (id INTEGER PRIMARY KEY, book_reference_id INTEGER, testament_reference_id INTEGER, name VARCHAR(50));
    CREATE TABLE verse (id INTEGER PRIMARY KEY, book_id INTEGER, chapter INTEGER, verse INTEGER, text TEXT);
    INSERT INTO metadata VALUES ('name','Versão de Teste');
    INSERT INTO book VALUES (1,1,1,'Gênesis'),(2,43,2,'João');`);
  if (!opts.empty) db.exec(`INSERT INTO verse VALUES (1,1,1,1,'  Texto de teste um. '),(2,1,1,2,'Texto de teste dois.'),(3,2,3,16,'Versículo falso.'),(4,2,3,17,''),(5,99,1,1,'livro inexistente');`);
  if (opts.drop) db.exec(`DROP TABLE ${opts.drop}`);
  return db;
}

describe('importar Bíblia SQLite (formato OpenLP)', () => {
  it('converte para beamly-bible-1 e o motor existente aceita o resultado', () => {
    const json = openLpToBeamlyJson(fake(), 'TESTE.sqlite');
    const parsed = parseBibleFile(json);
    expect(parsed.meta.name).toBe('Versão de Teste');
    expect(parsed.meta.abbreviation).toBe('TESTE');
    expect(parsed.verses).toEqual([
      { book: 1, chapter: 1, verse: 1, text: 'Texto de teste um.' },
      { book: 1, chapter: 1, verse: 2, text: 'Texto de teste dois.' },
      { book: 43, chapter: 3, verse: 16, text: 'Versículo falso.' },
    ]); // vazios e livros fora de 1..66 ignorados; espaços aparados
  });
  it('recusa uma base grande demais para ser uma Bíblia', () => {
    const db = fake();
    db.exec(`WITH RECURSIVE n(i) AS (SELECT 100 UNION ALL SELECT i + 1 FROM n WHERE i < 60200) INSERT INTO verse SELECT i,1,1,i,'x' FROM n;`);
    expect(() => openLpToBeamlyJson(db, 'x.sqlite')).toThrow(/too_large/);
  });
  it('recusa ficheiros que não são uma Bíblia OpenLP', () => {
    expect(() => openLpToBeamlyJson(fake({ drop: 'verse' }), 'x.sqlite')).toThrow(OpenLpError);
    expect(() => openLpToBeamlyJson(fake({ empty: true }), 'x.sqlite')).toThrow(/no_verses/);
  });
});
