import { mkdtempSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BeamlyDb } from '@beamly/database';
import { installBundledBibles } from '../src/bundled-bibles';

const REAL = fileURLToPath(new URL('../../../apps/desktop/bundled/bibles/', import.meta.url));
const mk = () => BeamlyDb.open(join(mkdtempSync(join(tmpdir(), 'bb-')), 'x.db'), { backupDir: join(tmpdir(), 'bb-bk') });

// Instalar uma Bíblia completa (31 mil versículos + índice) demora uns segundos num runner Windows: prazo largo.
describe('Bíblias incluídas (domínio público)', { timeout: 60_000 }, () => {
  it('a Almeida 1911 real instala-se completa e tem João 3:16', () => {
    const db = mk();
    const r = installBundledBibles(db, REAL);
    expect(r.errors).toEqual([]);
    expect(r.installed).toHaveLength(2);
    const t = db.listBibles().find((b) => b.abbreviation === 'ALM1911')!;
    expect(t.license).toBe('public-domain');
    expect(t.verseCount).toBeGreaterThan(31000);
    const v = db.bibleVerses(t.id, 43, [{ from: { c: 3, v: 16 }, to: { c: 3, v: 16 } }]);
    expect(v[0]!.text).toMatch(/^Porque Deus amou o mundo/);
  });
  it('a Bíblia Livre vem como licença aberta, com o crédito, e completa', () => {
    const db = mk();
    installBundledBibles(db, REAL);
    const t = db.listBibles().find((b) => b.abbreviation === 'BLIVRE')!;
    expect(t.license).toBe('open');
    expect(t.licenseNote).toMatch(/Atribuição 4\.0/);
    expect(t.licenseNote).toMatch(/Diego Santos/);
    expect(t.verseCount).toBeGreaterThan(31000);
    const v = db.bibleVerses(t.id, 43, [{ from: { c: 3, v: 16 }, to: { c: 3, v: 16 } }]);
    expect(v[0]!.text).toMatch(/^Porque Deus amou ao mundo/);
    expect(v[0]!.text).toBe(v[0]!.text.trim());
  });
  it('instala uma só vez: depois de apagada não volta', () => {
    const db = mk();
    installBundledBibles(db, REAL);
    const id = db.listBibles()[0]!.id;
    db.deleteBible(id);
    expect(installBundledBibles(db, REAL).installed).toEqual([]);
    expect(db.listBibles()).toHaveLength(1);
  });
  it('recusa licenças que não são públicas/abertas e nunca lança', () => {
    const db = mk();
    const dir = mkdtempSync(join(tmpdir(), 'bb-m-'));
    cpSync(join(REAL, 'ALM1911.xml'), join(dir, 'ALM1911.xml'));
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify([{ file: 'ALM1911.xml', name: 'X', abbreviation: 'X', language: 'pt', license: 'user-licensed' }]));
    const r = installBundledBibles(db, dir);
    expect(r.installed).toEqual([]);
    expect(r.errors.length).toBeGreaterThan(0);
    expect(db.listBibles()).toHaveLength(0);
  });
  it('pasta sem manifesto não faz nada', () => {
    expect(installBundledBibles(mk(), mkdtempSync(join(tmpdir(), 'bb-e-')))).toEqual({ installed: [], errors: [] });
  });
});
