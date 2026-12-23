import { mkdtempSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BeamlyDb as RealDb, importLegacyV0, LATEST_VERSION, MIGRATIONS } from '../src/index';

// Guarda todas as bases abertas pelo teste: no Windows não se apaga um ficheiro .db que ainda está aberto (EBUSY),
// por isso fecham-se todas antes de remover as pastas temporárias.
type BeamlyDb = RealDb;
const opened: RealDb[] = [];
const BeamlyDb = {
  open: (...args: Parameters<typeof RealDb.open>): RealDb => { const db = RealDb.open(...args); opened.push(db); return db; },
};
const dirs: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'beamly-db-')); dirs.push(d); return d; };
afterEach(() => {
  while (opened.length) { try { opened.pop()!.close(); } catch { /* já estava fechada */ } }
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const song = (text: string) => ({ kind: 'song' as const, title: 'Bloco', text, reference: null, groupLabel: 'Música', backgroundMediaId: null });

describe('BeamlyDb', () => {
  it('migra uma BD nova para a versão mais recente', () => {
    const db = BeamlyDb.open(':memory:');
    expect(db.schemaVersion).toBe(LATEST_VERSION);
  });

  it('recusa abrir uma BD de versão futura (sem corromper)', () => {
    const dir = tmp();
    const file = join(dir, 'a.db');
    const db = BeamlyDb.open(file);
    db.raw.exec(`PRAGMA user_version = ${LATEST_VERSION + 5}`);
    db.close();
    expect(() => BeamlyDb.open(file)).toThrow(/mais recente/);
  });

  it('cria cultos, slides e mantém a ordem; reordenar é transacional', () => {
    const db = BeamlyDb.open(':memory:');
    const s = db.createService('Domingo');
    const [a, b, c] = db.addSlides(s.id, [song('A'), song('B'), song('C')]);
    expect(db.listSlides(s.id).map((x) => x.content.text)).toEqual(['A', 'B', 'C']);
    db.reorderSlides(s.id, [c!.id, a!.id, b!.id]);
    expect(db.listSlides(s.id).map((x) => x.content.text)).toEqual(['C', 'A', 'B']);
    expect(() => db.reorderSlides(s.id, [a!.id])).toThrow('reorder_mismatch');
    expect(db.listSlides(s.id)).toHaveLength(3); // nada mudou após falha
  });

  it('editar cria nova revisão e preserva a anterior (slide no ar imutável)', () => {
    const db = BeamlyDb.open(':memory:');
    const s = db.createService('X');
    const [a] = db.addSlides(s.id, [song('v1')]);
    const upd = db.updateSlide(a!.id, song('v2'));
    expect(upd.rev).toBe(2);
    expect(db.getSlideRevision(a!.id, 1)!.content.text).toBe('v1');
    expect(db.getSlideRevision(a!.id, 2)!.content.text).toBe('v2');
    expect(db.updateSlide(a!.id, song('v2')).rev).toBe(2); // sem mudanças = sem nova rev
  });

  it('removido do culto continua acessível por revisão (para o que está no ar)', () => {
    const db = BeamlyDb.open(':memory:');
    const s = db.createService('X');
    const [a, b] = db.addSlides(s.id, [song('A'), song('B')]);
    db.removeSlide(a!.id);
    expect(db.listSlides(s.id).map((x) => x.id)).toEqual([b!.id]);
    expect(db.listSlides(s.id)[0]!.position).toBe(0);
    expect(db.getSlideRevision(a!.id, 1)!.content.text).toBe('A');
  });

  it('notas privadas persistem após reabrir a BD (problema #3)', () => {
    const file = join(tmp(), 'n.db');
    let db = BeamlyDb.open(file);
    const s = db.createService('X');
    const [a] = db.addSlides(s.id, [song('A')]);
    db.setNote(a!.id, 'lembrar do versículo 15');
    db.close();
    db = BeamlyDb.open(file);
    expect(db.getSlide(a!.id)!.note).toBe('lembrar do versículo 15');
  });

  it('biblioteca guarda o fundo ao reutilizar (problema #4)', () => {
    const db = BeamlyDb.open(':memory:');
    const hash = 'a'.repeat(64);
    db.saveLibraryItem({ kind: 'verse', title: 'Jo 3:16', contents: [{ ...song('x'), kind: 'verse', backgroundMediaId: hash }] });
    expect(db.listLibrary()[0]!.contents[0]!.backgroundMediaId).toBe(hash);
  });

  it('rejeita fundo que não seja hash local (URL externo)', () => {
    const db = BeamlyDb.open(':memory:');
    const s = db.createService('X');
    expect(() => db.addSlides(s.id, [{ ...song('x'), backgroundMediaId: 'https://cdn.exemplo/x.jpg' as never }])).toThrow();
  });

  it('estado ao vivo sobrevive ao reinício', async () => {
    const file = join(tmp(), 'l.db');
    let db = BeamlyDb.open(file);
    const { initialLiveState } = await import('@beamly/protocol');
    db.saveLiveState({ ...initialLiveState(), serviceId: 's', seq: 9, live: { slideId: 'x', rev: 2 } });
    db.close();
    db = BeamlyDb.open(file);
    expect(db.loadLiveState()?.live).toEqual({ slideId: 'x', rev: 2 });
  });

  it('dispositivos: token só em hash, revogação e pairing de uso único', () => {
    const db = BeamlyDb.open(':memory:');
    const { device, token } = db.createDevice('remote', 'iPhone');
    expect(db.authenticate(token)?.id).toBe(device.id);
    expect(db.authenticate('errado')).toBeNull();
    const stored = db.raw.prepare('SELECT token_hash FROM device').get() as { token_hash: string };
    expect(stored.token_hash).not.toContain(token);
    db.revokeDevice(device.id);
    expect(db.authenticate(token)).toBeNull();

    const { code } = db.createPairing('remote', 'Tablet');
    expect(db.redeemPairing(code)?.device.role).toBe('remote');
    expect(db.redeemPairing(code)).toBeNull(); // 2ª vez falha
    const expired = db.createPairing('remote', 'X', -1);
    expect(db.redeemPairing(expired.code)).toBeNull();
  });

  it('sessões de dispositivo expiram (Remote) e o pairing propaga o TTL', () => {
    const db = BeamlyDb.open(':memory:');
    const a = db.createDevice('remote', 'curto', 12);
    expect(a.device.expiresAt).not.toBeNull();
    expect(db.authenticate(a.token)).not.toBeNull();
    db.raw.prepare('UPDATE device SET expires_at = ? WHERE id = ?').run(new Date(Date.now() - 1000).toISOString(), a.device.id);
    expect(db.authenticate(a.token)).toBeNull();
    const local = db.createDevice('operator', 'Studio');
    expect(local.device.expiresAt).toBeNull();
    const { code } = db.createPairing('remote', 'Tel', 120, 6);
    const r = db.redeemPairing(code)!;
    const hours = (new Date(r.device.expiresAt!).getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(5.9);
    expect(hours).toBeLessThanOrEqual(6);
  });

  it('migra da v1 para a v2 preservando dados', () => {
    const dir = tmp();
    const file = join(dir, 'm.db');
    const v1 = BeamlyDb.open(file, { migrations: MIGRATIONS.slice(0, 1) });
    v1.raw.prepare("INSERT INTO device(id,name,role,token_hash,created_at) VALUES ('d1','Studio','operator','h',?)").run(new Date().toISOString());
    v1.close();
    const v2 = BeamlyDb.open(file, { backupDir: join(dir, 'bk') });
    expect(v2.schemaVersion).toBe(LATEST_VERSION);
    expect(v2.listDevices()).toHaveLength(1);
    expect(readdirSync(join(dir, 'bk'))).toHaveLength(1);
  });

  it('faz cópia de segurança consistente antes de migrar uma BD com dados', () => {
    const dir = tmp();
    const file = join(dir, 'old.db');
    let db = BeamlyDb.open(file);
    db.createService('Dados importantes');
    db.close();
    const extra = [...MIGRATIONS, { version: LATEST_VERSION + 1, name: 'teste', sql: 'CREATE TABLE extra(x)' }];
    db = BeamlyDb.open(file, { backupDir: join(dir, 'backups'), migrations: extra });
    expect(db.schemaVersion).toBe(LATEST_VERSION + 1);
    const files = readdirSync(join(dir, 'backups'));
    expect(files).toHaveLength(1);
    const bk = BeamlyDb.open(join(dir, 'backups', files[0]!), { migrations: MIGRATIONS });
    expect(bk.listServices()[0]!.name).toBe('Dados importantes');
  });

  it('migração que falha faz rollback e não deixa a BD a meio', () => {
    const dir = tmp();
    const file = join(dir, 'f.db');
    BeamlyDb.open(file).close();
    const bad = [...MIGRATIONS, { version: LATEST_VERSION + 1, name: 'má', sql: 'CREATE TABLE ok(x); CREATE TABLE ok(x);' }];
    expect(() => BeamlyDb.open(file, { migrations: bad })).toThrow();
    const db = BeamlyDb.open(file);
    expect(db.schemaVersion).toBe(LATEST_VERSION);
    expect(db.raw.prepare("SELECT name FROM sqlite_master WHERE name = 'ok'").get()).toBeUndefined();
  });
});

describe('Bíblia (traduções instaladas pelo utilizador)', () => {
  const meta = (id = 'tst-pt') => ({ id, name: 'Tradução de Teste', abbreviation: 'TST', language: 'pt', license: 'public-domain' as const, licenseNote: 'teste', source: 'fixture' });
  const verses = [
    { book: 43, chapter: 3, verse: 16, text: 'Porque Deus amou o mundo de tal maneira' },
    { book: 43, chapter: 3, verse: 17, text: 'Pois Deus enviou o seu Filho ao mundo' },
    { book: 43, chapter: 3, verse: 18, text: 'Quem nele crê não é condenado' },
    { book: 43, chapter: 4, verse: 1, text: 'Quando o Senhor soube disso' },
    { book: 1, chapter: 1, verse: 1, text: 'No princípio criou Deus os céus e a terra' },
  ];
  const R = (c: number, v: number, c2 = c, v2 = v) => ({ from: { c, v }, to: { c: c2, v: v2 } });

  it('instala, lista, lê intervalos (incl. entre capítulos) sem repetidos e por ordem', () => {
    const db = BeamlyDb.open(join(tmp(), 'b.db'));
    const t = db.installBible(meta(), verses);
    expect(t).toMatchObject({ id: 'tst-pt', verseCount: 5, license: 'public-domain' });
    expect(db.listBibles().map((b) => b.id)).toEqual(['tst-pt']);
    expect(db.bibleVerses('tst-pt', 43, [R(3, 16)]).map((v) => v.verse)).toEqual([16]);
    expect(db.bibleVerses('tst-pt', 43, [R(3, 16, 3, 18)]).map((v) => v.verse)).toEqual([16, 17, 18]);
    expect(db.bibleVerses('tst-pt', 43, [R(3, 1, 3, 999)]).map((v) => v.verse)).toEqual([16, 17, 18]); // capítulo inteiro
    expect(db.bibleVerses('tst-pt', 43, [R(3, 17, 4, 1)]).map((v) => `${v.chapter}:${v.verse}`)).toEqual(['3:17', '3:18', '4:1']);
    expect(db.bibleVerses('tst-pt', 43, [R(3, 16, 3, 17), R(3, 17, 3, 18)]).map((v) => v.verse)).toEqual([16, 17, 18]); // sobrepostos
    expect(db.bibleVerses('tst-pt', 43, [R(3, 18), R(3, 16)]).map((v) => v.verse)).toEqual([16, 18]); // ordem de leitura
    expect(db.bibleVerses('tst-pt', 43, [R(9, 9)])).toEqual([]);
    expect(db.bibleVerses('nao-existe', 43, [R(3, 16)])).toEqual([]);
    expect(db.bibleVerses('tst-pt', 40, [R(3, 16)])).toEqual([]); // outro livro
  });

  it('pesquisa por texto: sem acentos, sem maiúsculas, várias palavras, prefixo na última', () => {
    const db = BeamlyDb.open(join(tmp(), 'b.db'));
    db.installBible(meta(), verses);
    const hit = (q: string) => db.bibleSearch('tst-pt', q).map((v) => `${v.book}:${v.chapter}:${v.verse}`);
    expect(hit('principio')).toEqual(['1:1:1']);      // sem acento
    expect(hit('PRINCÍPIO')).toEqual(['1:1:1']);
    expect(hit('deus amou')).toEqual(['43:3:16']);     // todas as palavras
    expect(hit('Deus').sort()).toEqual(['1:1:1', '43:3:16', '43:3:17']);
    expect(hit('cond')).toEqual(['43:3:18']);          // prefixo na última palavra
    expect(hit('inexistente')).toEqual([]);
    expect(hit('')).toEqual([]);
    expect(hit('   ')).toEqual([]);
    expect(db.bibleSearch('tst-pt', 'deus', 1)).toHaveLength(1);
    expect(db.bibleSearch('outra', 'deus')).toEqual([]);
  });

  it('a pesquisa nunca interpreta sintaxe FTS nem SQL do utilizador', () => {
    const db = BeamlyDb.open(join(tmp(), 'b.db'));
    db.installBible(meta(), verses);
    for (const q of ['"', '" OR 1=1 --', 'deus NEAR/3 mundo', 'deus*', '(deus', 'deus AND', "'; DROP TABLE bible_verse;--", 'text:deus', '-deus', '^deus', 'a'.repeat(3000)]) {
      expect(() => db.bibleSearch('tst-pt', q), q).not.toThrow();
    }
    expect(db.listBibles()).toHaveLength(1);
    expect(db.bibleVerses('tst-pt', 43, [R(3, 16)])).toHaveLength(1);
  });

  it('reinstalar exige replace; replace substitui por completo; apagar remove também o índice', () => {
    const db = BeamlyDb.open(join(tmp(), 'b.db'));
    db.installBible(meta(), verses);
    expect(() => db.installBible(meta(), verses)).toThrowError('bible_exists');
    db.installBible(meta(), [{ book: 43, chapter: 3, verse: 16, text: 'Texto novo único' }], true);
    expect(db.getBible('tst-pt')!.verseCount).toBe(1);
    expect(db.bibleVerses('tst-pt', 43, [R(3, 17)])).toEqual([]);
    expect(db.bibleSearch('tst-pt', 'amou')).toEqual([]);     // o índice antigo não ficou para trás
    expect(db.bibleSearch('tst-pt', 'novo')).toHaveLength(1);
    expect(db.deleteBible('tst-pt')).toBe(true);
    expect(db.deleteBible('tst-pt')).toBe(false);
    expect(db.bibleSearch('tst-pt', 'novo')).toEqual([]);
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM bible_verse').get()).toEqual({ n: 0 });
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM bible_fts').get()).toEqual({ n: 0 });
  });

  it('instalação é atómica: se falhar a meio não fica nada (nem a tradução antiga é perdida)', () => {
    const db = BeamlyDb.open(join(tmp(), 'b.db'));
    const dup = [...verses, { ...verses[0]! }]; // chave repetida → erro a meio da inserção
    expect(() => db.installBible(meta('x-pt'), dup)).toThrow();
    expect(db.getBible('x-pt')).toBeNull();
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM bible_verse').get()).toEqual({ n: 0 });
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM bible_fts').get()).toEqual({ n: 0 });
    db.installBible(meta('y-pt'), verses);
    expect(() => db.installBible(meta('y-pt'), dup, true)).toThrow(); // replace falhado
    expect(db.getBible('y-pt')!.verseCount).toBe(5);                  // a antiga continua intacta
    expect(db.bibleSearch('y-pt', 'princípio')).toHaveLength(1);
  });

  it('licença inválida é recusada pela BD; duas traduções convivem', () => {
    const db = BeamlyDb.open(join(tmp(), 'b.db'));
    expect(() => db.installBible({ ...meta(), license: 'qualquer' as never }, verses)).toThrow();
    db.installBible(meta('a-pt'), verses);
    db.installBible({ ...meta('b-en'), language: 'en', abbreviation: 'BEN' }, [{ book: 43, chapter: 3, verse: 16, text: 'For God so loved the world' }]);
    expect(db.listBibles().map((b) => b.id).sort()).toEqual(['a-pt', 'b-en']);
    expect(db.bibleSearch('b-en', 'loved')).toHaveLength(1);
    expect(db.bibleSearch('a-pt', 'loved')).toEqual([]);
  });

  it('migra uma BD v4 com dados para v5 sem perder nada (e faz backup)', () => {
    const dir = tmp(); const file = join(dir, 'v4.db');
    const v4 = BeamlyDb.open(file, { migrations: MIGRATIONS.slice(0, 4) });
    const svc = v4.createService('Antigo'); v4.addSlides(svc.id, [song('um')]);
    v4.close();
    const v5 = BeamlyDb.open(file, { backupDir: join(dir, 'bk') });
    expect(v5.schemaVersion).toBe(LATEST_VERSION);
    expect(v5.listServices()).toHaveLength(1);
    expect(v5.listBibles()).toEqual([]);
    expect(readdirSync(join(dir, 'bk'))).toHaveLength(1);
  });
});

describe('Beamly Stage (nota para o palco)', () => {
  it('guarda a nota do palco separada da privada, persiste e é copiada ao duplicar', () => {
    const dir = tmp(); const file = join(dir, 's.db');
    const db = BeamlyDb.open(file);
    const svc = db.createService('X');
    const [s] = db.addSlides(svc.id, [song('a')], ['privada']);
    expect(s!.stageNote).toBe('');
    db.setStageNote(s!.id, 'Tom: G · 72 bpm');
    const copy = db.duplicateService(svc.id, 'Cópia');
    expect(db.listSlides(copy.id)[0]).toMatchObject({ stageNote: 'Tom: G · 72 bpm', note: 'privada' });
    db.close();
    const re = BeamlyDb.open(file).getSlide(s!.id)!;
    expect(re).toMatchObject({ stageNote: 'Tom: G · 72 bpm', note: 'privada' });
  });
  it('migra uma BD v3 com slides sem perder nada (nota do palco começa vazia)', () => {
    const dir = tmp(); const file = join(dir, 'v3.db');
    const v3 = BeamlyDb.open(file, { migrations: MIGRATIONS.slice(0, 3) });
    const t = new Date().toISOString();
    v3.raw.prepare("INSERT INTO service(id,name,created_at,updated_at) VALUES ('s1','Antigo',?,?)").run(t, t);
    v3.raw.prepare("INSERT INTO slide(id,service_id,position,rev,note,created_at,updated_at) VALUES ('x1','s1',0,1,'n',?,?)").run(t, t);
    v3.raw.prepare('INSERT INTO slide_revision(slide_id,rev,content,created_at) VALUES (?,?,?,?)').run('x1', 1, JSON.stringify(song('um')), t);
    v3.close();
    const v4 = BeamlyDb.open(file, { backupDir: join(dir, 'bk') });
    expect(v4.schemaVersion).toBe(LATEST_VERSION);
    expect(v4.listSlides('s1')[0]).toMatchObject({ note: 'n', stageNote: '' });
    expect(readdirSync(join(dir, 'bk'))).toHaveLength(1);
  });
});

describe('Beamly Flow (momentos)', () => {
  const mk = () => {
    const db = BeamlyDb.open(':memory:');
    const svc = db.createService('Domingo');
    const slides = db.addSlides(svc.id, ['a', 'b', 'c', 'd', 'e'].map(song), ['n-a', 'n-b', 'n-c', 'n-d', 'n-e']);
    return { db, svc, slides };
  };
  const order = (db: BeamlyDb, id: string) => db.listSlides(id).map((s) => s.content.text);

  it('migra uma BD v2 com cultos e slides para a v3 sem perder nada (e faz backup)', () => {
    const dir = tmp();
    const file = join(dir, 'f.db');
    const v2 = BeamlyDb.open(file, { migrations: MIGRATIONS.slice(0, 2) });
    // SQL direto: o código atual já espera a coluna moment_id, que numa BD v2 ainda não existe
    const t = new Date().toISOString();
    v2.raw.prepare("INSERT INTO service(id,name,created_at,updated_at) VALUES ('s1','Antigo',?,?)").run(t, t);
    ([['x1', 0, 'um', 'nota 1'], ['x2', 1, 'dois', 'nota 2']] as const).forEach(([id, pos, text, note]) => {
      v2.raw.prepare("INSERT INTO slide(id,service_id,position,rev,note,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").run(id, 's1', pos, 1, note, t, t);
      v2.raw.prepare("INSERT INTO slide_revision(slide_id,rev,content,created_at) VALUES (?,?,?,?)").run(id, 1, JSON.stringify(song(text)), t);
    });
    const svc = { id: 's1' };
    v2.close();
    const v3 = BeamlyDb.open(file, { backupDir: join(dir, 'bk') });
    expect(v3.schemaVersion).toBe(LATEST_VERSION);
    expect(order(v3, svc.id)).toEqual(['um', 'dois']);
    expect(v3.listSlides(svc.id).map((x) => x.note)).toEqual(['nota 1', 'nota 2']);
    expect(v3.listSlides(svc.id).every((x) => x.momentId === null)).toBe(true);
    expect(v3.listMoments(svc.id)).toEqual([]);
    expect(readdirSync(join(dir, 'bk'))).toHaveLength(1);
  });

  it('cria momentos em sequência e valida os campos', () => {
    const { db, svc } = mk();
    const m1 = db.createMoment(svc.id, { kind: 'welcome', title: 'Boas-vindas', plannedSeconds: 300 });
    const m2 = db.createMoment(svc.id, { kind: 'worship', title: 'Louvor', responsible: 'Ana' });
    expect(db.listMoments(svc.id).map((m) => [m.title, m.position, m.state])).toEqual([['Boas-vindas', 0, 'pending'], ['Louvor', 1, 'pending']]);
    expect(m1.plannedSeconds).toBe(300);
    expect(m2.responsible).toBe('Ana');
    expect(() => db.createMoment(svc.id, { kind: 'welcome', title: '   ' })).toThrow();
    expect(() => db.createMoment(svc.id, { kind: 'nada' as never, title: 'x' })).toThrow();
    expect(() => db.createMoment('nao-existe', { kind: 'custom', title: 'x' })).toThrow('service_not_found');
  });

  it('atribuir slides agrupa-os no fim do momento e os sem momento ficam no fim', () => {
    const { db, svc, slides } = mk();
    const [a, b, c, d, e] = slides.map((x) => x.id) as [string, string, string, string, string];
    const louvor = db.createMoment(svc.id, { kind: 'worship', title: 'Louvor' });
    const sermao = db.createMoment(svc.id, { kind: 'sermon', title: 'Pregação' });
    db.assignSlides(sermao.id, [e]);
    db.assignSlides(louvor.id, [c, a]);
    // louvor: c, a (pela ordem dada); pregação: e; sem momento: b, d (ordem relativa original)
    expect(order(db, svc.id)).toEqual(['c', 'a', 'e', 'b', 'd']);
    expect(db.listSlides(svc.id).map((x) => x.position)).toEqual([0, 1, 2, 3, 4]);
    expect(db.getSlide(b)!.momentId).toBeNull();
    expect(db.getSlide(d)!.momentId).toBeNull();
  });

  it('reordenar momentos arrasta os seus slides; reordenar slides não atravessa a fronteira', () => {
    const { db, svc, slides } = mk();
    const ids = slides.map((x) => x.id);
    const m1 = db.createMoment(svc.id, { kind: 'worship', title: 'Louvor' });
    const m2 = db.createMoment(svc.id, { kind: 'sermon', title: 'Pregação' });
    db.assignSlides(m1.id, [ids[0]!, ids[1]!]);
    db.assignSlides(m2.id, [ids[2]!, ids[3]!]);
    expect(order(db, svc.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    db.reorderMoments(svc.id, [m2.id, m1.id]);
    expect(order(db, svc.id)).toEqual(['c', 'd', 'a', 'b', 'e']);
    // tenta pôr 'a' (louvor) antes de 'c' (pregação): a fronteira repõe a ordem
    db.reorderSlides(svc.id, [ids[0]!, ids[2]!, ids[3]!, ids[1]!, ids[4]!]);
    expect(order(db, svc.id)).toEqual(['c', 'd', 'a', 'b', 'e']);
    // dentro do mesmo momento é livre
    db.reorderSlides(svc.id, [ids[3]!, ids[2]!, ids[0]!, ids[1]!, ids[4]!]);
    expect(order(db, svc.id)).toEqual(['d', 'c', 'a', 'b', 'e']);
    expect(() => db.reorderMoments(svc.id, [m1.id])).toThrow('reorder_mismatch');
  });

  it('apagar um momento NUNCA apaga os slides: ficam sem momento', () => {
    const { db, svc, slides } = mk();
    const m = db.createMoment(svc.id, { kind: 'prayer', title: 'Oração' });
    db.assignSlides(m.id, [slides[0]!.id]);
    db.deleteMoment(m.id);
    expect(db.listMoments(svc.id)).toEqual([]);
    expect(order(db, svc.id)).toHaveLength(5);
    expect(db.listSlides(svc.id).every((x) => x.momentId === null)).toBe(true);
  });

  it('actualizar: estado, notas privadas e duração persistem após reabrir', () => {
    const dir = tmp();
    const file = join(dir, 'p.db');
    const db = BeamlyDb.open(file);
    const svc = db.createService('X');
    const m = db.createMoment(svc.id, { kind: 'sermon', title: 'Pregação' });
    db.updateMoment(m.id, { notes: 'não esquecer a ilustração', plannedSeconds: 1800, state: 'prepared', responsible: 'Pr. João' });
    db.close();
    const re = BeamlyDb.open(file).getMoment(m.id)!;
    expect(re).toMatchObject({ notes: 'não esquecer a ilustração', plannedSeconds: 1800, state: 'prepared', responsible: 'Pr. João', title: 'Pregação' });
  });

  it('um patch parcial não repõe os campos em falta (defeito apanhado pelo teste)', () => {
    const { db, svc } = mk();
    const m = db.createMoment(svc.id, { kind: 'sermon', title: 'Pregação', responsible: 'Pr. João', notes: 'privado', plannedSeconds: 1800 });
    db.updateMoment(m.id, { state: 'done' });
    expect(db.getMoment(m.id)).toMatchObject({ state: 'done', responsible: 'Pr. João', notes: 'privado', plannedSeconds: 1800, title: 'Pregação', kind: 'sermon' });
    db.updateMoment(m.id, { title: 'Novo título' });
    expect(db.getMoment(m.id)).toMatchObject({ title: 'Novo título', state: 'done', responsible: 'Pr. João', plannedSeconds: 1800 });
  });

  it('atribuir a momento de outro culto é recusado', () => {
    const { db, slides } = mk();
    const other = db.createService('Outro');
    const m = db.createMoment(other.id, { kind: 'custom', title: 'Outro momento' });
    expect(() => db.assignSlides(m.id, [slides[0]!.id])).toThrow('service_mismatch');
  });

  it('duplicar um culto copia momentos, atribuições E as notas privadas (defeito anterior), com estados repostos', () => {
    const { db, svc, slides } = mk();
    const m = db.createMoment(svc.id, { kind: 'worship', title: 'Louvor', notes: 'tom G', plannedSeconds: 600 });
    db.assignSlides(m.id, [slides[3]!.id, slides[1]!.id]);
    db.updateMoment(m.id, { state: 'done' });
    const copy = db.duplicateService(svc.id, 'Cópia');
    const cm = db.listMoments(copy.id);
    expect(cm).toHaveLength(1);
    expect(cm[0]).toMatchObject({ title: 'Louvor', notes: 'tom G', plannedSeconds: 600, state: 'pending' });
    expect(cm[0]!.id).not.toBe(m.id);
    const cs = db.listSlides(copy.id);
    expect(cs.map((x) => x.content.text)).toEqual(['d', 'b', 'a', 'c', 'e']);
    expect(cs.map((x) => x.note)).toEqual(['n-d', 'n-b', 'n-a', 'n-c', 'n-e']);
    expect(cs.slice(0, 2).every((x) => x.momentId === cm[0]!.id)).toBe(true);
    // o original não foi tocado
    expect(db.listMoments(svc.id)[0]!.state).toBe('done');
  });

  it('adicionar slides diretamente a um momento', () => {
    const { db, svc } = mk();
    const m = db.createMoment(svc.id, { kind: 'announcements', title: 'Avisos' });
    const added = db.addSlides(svc.id, [song('aviso 1'), song('aviso 2')], [], m.id);
    expect(added.every((x) => x.momentId === m.id)).toBe(true);
    expect(order(db, svc.id).slice(0, 2)).toEqual(['aviso 1', 'aviso 2']);
  });
});

describe('importador do v0', () => {
  const v0 = (dir: string) => {
    writeFileSync(join(dir, 'sessions.json'), JSON.stringify([
      { id: 's1', name: 'Culto 21/09', slides: [
        { id: 'a', type: 'song', title: 'Bloco 1', text: 'Grande é o Senhor', groupLabel: 'Grande é o Senhor', note: 'tom: G', backgroundImage: 'https://images.pexels.com/x.jpg' },
        { id: 'b', type: 'verse', title: 'Jo 3:16', text: 'Porque Deus amou...', reference: 'João 3:16' },
      ] },
    ]));
    writeFileSync(join(dir, 'library.json'), JSON.stringify([
      { id: 'l1', type: 'song', title: 'Rocha', rawText: 'Estrofe 1\n\nEstrofe 2' },
      { id: 'l2', type: 'verse', title: 'Sl 23', reference: 'Salmos 23:1', text: 'O Senhor é o meu pastor' },
    ]));
  };

  it('importa sessões, notas e biblioteca sem tocar nos ficheiros de origem', async () => {
    const dir = tmp();
    v0(dir);
    const before = readdirSync(dir).sort();
    const db = BeamlyDb.open(':memory:');
    const hash = 'b'.repeat(64);
    const r = await importLegacyV0(db, dir, async () => hash);
    expect(r).toMatchObject({ services: 1, slides: 2, libraryItems: 2 });
    const svc = db.listServices()[0]!;
    const slides = db.listSlides(svc.id);
    expect(slides[0]!.note).toBe('tom: G');
    expect(slides[0]!.content.backgroundMediaId).toBe(hash);
    expect(db.listLibrary().find((l) => l.title === 'Rocha')!.contents).toHaveLength(2);
    expect(readdirSync(dir).sort()).toEqual(before);
  });

  it('é idempotente e regista aviso quando não consegue obter o fundo', async () => {
    const dir = tmp();
    v0(dir);
    const db = BeamlyDb.open(':memory:');
    const r1 = await importLegacyV0(db, dir);
    expect(r1.warnings.some((w) => w.includes('pexels'))).toBe(true);
    const r2 = await importLegacyV0(db, dir);
    expect(r2).toMatchObject({ services: 0, slides: 0, libraryItems: 0 });
    expect(db.listServices()).toHaveLength(1);
  });

  it('tolera JSON corrompido e pastas vazias', async () => {
    const dir = tmp();
    writeFileSync(join(dir, 'sessions.json'), '{corrompido');
    const db = BeamlyDb.open(':memory:');
    const r = await importLegacyV0(db, dir);
    expect(r.services).toBe(0);
    expect(r.warnings.length).toBe(1);
  });
});

describe('biblioteca musical', () => {
  const sec = (id: string, text: string) => ({ id, kind: 'verse' as const, label: `Verso ${id}`, text });

  it('cria, lê, atualiza e apaga (soft) uma música, com arranjos validados', () => {
    const db = BeamlyDb.open(':memory:');
    const s = db.createSong({ title: 'Grande é o Senhor', authors: 'Ana', themes: ['Adoração'], sections: [sec('s1', 'a'), sec('s2', 'b')], arrangements: [{ id: 'a1', name: 'Domingo', order: ['s1', 's2', 's1'] }] });
    expect(db.getSong(s.id)).toMatchObject({ title: 'Grande é o Senhor', authors: 'Ana', themes: ['Adoração'], favorite: false, useCount: 0, lastUsedAt: null });
    expect(db.getSong(s.id)!.arrangements[0]!.order).toEqual(['s1', 's2', 's1']);
    expect(() => db.createSong({ title: 'x', sections: [sec('s1', 'a')], arrangements: [{ id: 'a1', name: 'n', order: ['zz'] }] })).toThrow();
    expect(() => db.createSong({ title: 'x', sections: [sec('s1', 'a'), sec('s1', 'b')] })).toThrow();
    const up = db.updateSong(s.id, { title: 'Novo título', sections: [sec('s1', 'z')] });
    expect(up?.title).toBe('Novo título');
    expect(up?.arrangements).toEqual([]);
    expect(db.updateSong('nao-existe', { title: 'x', sections: [sec('s1', 'a')] })).toBeNull();
    db.deleteSong(s.id);
    expect(db.getSong(s.id)).toBeNull();
    expect(db.listSongs()).toEqual([]);
  });

  it('favoritos e histórico de uso (quantas vezes, quando, em que culto)', () => {
    const db = BeamlyDb.open(':memory:');
    const svc = db.createService('Culto A');
    const s = db.createSong({ title: 'Música', sections: [sec('s1', 'a')] });
    expect(db.setSongFavorite(s.id, true)).toBe(true);
    expect(db.setSongFavorite('x', true)).toBe(false);
    db.recordSongUse(s.id, svc.id);
    db.recordSongUse(s.id, null);
    const got = db.getSong(s.id)!;
    expect(got.favorite).toBe(true);
    expect(got.useCount).toBe(2);
    expect(got.lastUsedAt).toBeTruthy();
    const h = db.songHistory(s.id);
    expect(h).toHaveLength(2);
    expect(h[1]).toMatchObject({ serviceId: svc.id, serviceName: 'Culto A' });
  });

  it('lista por título sem distinguir maiúsculas', () => {
    const db = BeamlyDb.open(':memory:');
    for (const t of ['zebra', 'Abraço', 'bênção']) db.createSong({ title: t, sections: [sec('s1', 'a')] });
    expect(db.listSongs().map((x) => x.title)).toEqual(['Abraço', 'bênção', 'zebra']);
  });

  it('converte os louvores antigos da biblioteca uma única vez', () => {
    const db = BeamlyDb.open(':memory:');
    db.saveLibraryItem({ kind: 'song', title: 'Antigo', contents: [{ kind: 'song', title: '1', text: 'linha 1', reference: null, groupLabel: 'Antigo' }, { kind: 'song', title: '2', text: 'linha 2' }] });
    db.saveLibraryItem({ kind: 'verse', title: 'Salmo', contents: [{ kind: 'verse', title: 'S', text: 'texto' }] });
    db.setSetting('songs.legacyMigrated', false);
    db.migrateLegacySongs();
    expect(db.listSongs().map((x) => [x.title, x.sections.length, x.source])).toEqual([['Antigo', 2, 'biblioteca anterior']]);
    expect(db.listLibrary().map((x) => x.kind)).toEqual(['verse']);
    db.migrateLegacySongs();
    expect(db.listSongs()).toHaveLength(1);
  });
});
