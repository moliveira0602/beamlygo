import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  initialLiveState, LiveState, Role, Slide, SlideContent,
  type Service, type SlideContentInput,
 Moment, MomentInput, MomentPatch,
  type BibleTranslation, type BibleVerseDto,
  SongInput, type Song, type SongInput as SongInputType,
} from '@beamly/protocol';

/** Intervalo de versículos (estruturalmente igual ao `BibleRef.ranges` de @beamly/core; evita dependência circular). */
export interface BibleRangeLike { from: { c: number; v: number }; to: { c: number; v: number } }
export interface BibleInstallMeta { id: string; name: string; abbreviation: string; language: string; license: 'public-domain' | 'open' | 'user-licensed'; licenseNote: string; source: string }
import { MIGRATIONS, type Migration } from './migrations';
import { uuidv7 } from './ids';

const now = () => new Date().toISOString();
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const newToken = () => randomBytes(32).toString('base64url');
const newCode = () => String(1000000 + (randomBytes(4).readUInt32BE(0) % 9000000)); // 7 dígitos

export interface OpenOptions {
  /** Pasta onde guardar cópias antes de migrar uma BD existente. */
  backupDir?: string;
  /** Só para testes: substitui a lista de migrações. */
  migrations?: Migration[];
}

export interface LibraryItem {
  id: string;
  kind: 'song' | 'verse' | 'topic' | 'notice';
  title: string;
  contents: SlideContent[];
  createdAt: string;
  updatedAt: string;
}
export interface DeviceRow {
  id: string; name: string; role: Role; createdAt: string; lastSeenAt: string | null; revokedAt: string | null; expiresAt: string | null;
}
export interface MediaRow { hash: string; mime: string; size: number; originalName: string; createdAt: string; credit: string; creditUrl: string }

type Row = Record<string, unknown>;

export class BeamlyDb {
  readonly raw: DatabaseSync;
  private constructor(raw: DatabaseSync) { this.raw = raw; }

  static open(file: string, opts: OpenOptions = {}): BeamlyDb {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    const raw = new DatabaseSync(file);
    raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');
    const db = new BeamlyDb(raw);
    try {
      db.migrate(file, opts);
      if (db.schemaVersion >= 6) db.migrateLegacySongs();
    } catch (e) {
      // Não deixar a ligação aberta quando a abertura falha (BD de versão futura, migração que falha):
      // no Windows um ficheiro aberto não pode ser apagado nem restaurado a partir de uma cópia.
      try { raw.close(); } catch { /* já fechada */ }
      throw e;
    }
    return db;
  }

  close() { this.raw.close(); }

  /** Verificação rápida de integridade do SQLite (usada pelo Ready Check). */
  quickCheck(): boolean {
    try { return (this.raw.prepare('PRAGMA quick_check').get() as { quick_check: string }).quick_check === 'ok'; } catch { return false; }
  }

  get schemaVersion(): number {
    return (this.raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  }

  private migrate(file: string, opts: OpenOptions) {
    const all = opts.migrations ?? MIGRATIONS;
    const latest = all[all.length - 1]!.version;
    const current = this.schemaVersion;
    if (current > latest) {
      throw new Error(`A base de dados (v${current}) é mais recente que esta versão da aplicação (v${latest}). Atualize o Beamly; não é seguro abrir.`);
    }
    const pending = all.filter((m) => m.version > current);
    if (pending.length === 0) return;
    // Cópia de segurança consistente (VACUUM INTO) antes de alterar uma BD que já tinha dados.
    if (current > 0 && file !== ':memory:' && opts.backupDir && existsSync(file) && statSync(file).size > 0) {
      mkdirSync(opts.backupDir, { recursive: true });
      const target = join(opts.backupDir, `pre-migration-v${current}-${now().replace(/[:.]/g, '-')}.db`);
      this.raw.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
    }
    for (const m of pending) {
      this.tx(() => {
        this.raw.exec(m.sql);
        this.raw.exec(`PRAGMA user_version = ${m.version}`);
      });
    }
  }

  /** Transação com rollback automático. */
  private depth = 0;
  tx<T>(fn: () => T): T {
    const nested = this.depth > 0;
    const sp = `sp_${this.depth}`;
    this.raw.exec(nested ? `SAVEPOINT ${sp}` : 'BEGIN IMMEDIATE');
    this.depth++;
    try {
      const out = fn();
      this.depth--;
      this.raw.exec(nested ? `RELEASE ${sp}` : 'COMMIT');
      return out;
    } catch (e) {
      this.depth--;
      this.raw.exec(nested ? `ROLLBACK TO ${sp}; RELEASE ${sp}` : 'ROLLBACK');
      throw e;
    }
  }

  private all(sql: string, ...p: Array<string | number | null>): Row[] { return this.raw.prepare(sql).all(...p) as Row[]; }
  private get(sql: string, ...p: Array<string | number | null>): Row | undefined { return this.raw.prepare(sql).get(...p) as Row | undefined; }
  private run(sql: string, ...p: Array<string | number | null>) { return this.raw.prepare(sql).run(...p); }

  // ─────────── Cultos ───────────
  listServices(): Service[] {
    return this.all(
      `SELECT s.id, s.name, s.created_at, s.updated_at,
              (SELECT COUNT(*) FROM slide x WHERE x.service_id = s.id AND x.deleted_at IS NULL) AS n
         FROM service s WHERE s.deleted_at IS NULL ORDER BY s.updated_at DESC`,
    ).map((r) => ({ id: r.id as string, name: r.name as string, createdAt: r.created_at as string, updatedAt: r.updated_at as string, slideCount: Number(r.n) }));
  }

  getService(id: string): Service | null {
    const r = this.get('SELECT id, name, created_at, updated_at FROM service WHERE id = ? AND deleted_at IS NULL', id);
    return r ? { id: r.id as string, name: r.name as string, createdAt: r.created_at as string, updatedAt: r.updated_at as string } : null;
  }

  createService(name: string, id = uuidv7()): Service {
    const t = now();
    this.run('INSERT INTO service(id,name,created_at,updated_at) VALUES (?,?,?,?)', id, name.trim() || 'Culto sem nome', t, t);
    return this.getService(id)!;
  }

  renameService(id: string, name: string) {
    this.run('UPDATE service SET name = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', name.trim() || 'Culto sem nome', now(), id);
  }

  /** Remoção lógica: o conteúdo continua recuperável e as revisões no ar não se perdem. */
  deleteService(id: string) {
    this.run('UPDATE service SET deleted_at = ?, updated_at = ? WHERE id = ?', now(), now(), id);
  }

  duplicateService(id: string, name: string): Service {
    return this.tx(() => {
      const copy = this.createService(name);
      // momentos primeiro, para mapear id antigo → novo
      const map = new Map<string, string>();
      for (const m of this.listMoments(id)) {
        const n = this.createMoment(copy.id, { kind: m.kind, title: m.title, responsible: m.responsible, notes: m.notes, plannedSeconds: m.plannedSeconds });
        // a cópia nasce 'pending': nada está concluído
        map.set(m.id, n.id);
      }
      const src = this.listSlides(id);
      const created = this.addSlides(copy.id, src.map((s) => s.content), src.map((s) => s.note)); // inclui as notas privadas
      src.forEach((s, i) => {
        if (s.momentId && map.has(s.momentId)) this.run('UPDATE slide SET moment_id = ? WHERE id = ?', map.get(s.momentId)!, created[i]!.id);
        if (s.stageNote) this.setStageNote(created[i]!.id, s.stageNote);
      });
      this.normalizeOrder(copy.id);
      return copy;
    });
  }

  // ─────────── Slides ───────────
  private rowToSlide(r: Row): Slide {
    return Slide.parse({
      id: r.id, serviceId: r.service_id, position: Number(r.position), rev: Number(r.rev), note: r.note, momentId: (r.moment_id as string | null) ?? null, stageNote: (r.stage_note as string | null) ?? '',
      content: JSON.parse(r.content as string),
    });
  }

  listSlides(serviceId: string): Slide[] {
    return this.all(
      `SELECT s.id, s.service_id, s.position, s.rev, s.note, s.moment_id, s.stage_note, r.content
         FROM slide s JOIN slide_revision r ON r.slide_id = s.id AND r.rev = s.rev
        WHERE s.service_id = ? AND s.deleted_at IS NULL ORDER BY s.position`, serviceId,
    ).map((r) => this.rowToSlide(r));
  }

  /** Slide (revisão corrente) mesmo se removido do culto — necessário para o que está no ar. */
  getSlide(id: string): Slide | null {
    const r = this.get(
      `SELECT s.id, s.service_id, s.position, s.rev, s.note, s.moment_id, s.stage_note, r.content
         FROM slide s JOIN slide_revision r ON r.slide_id = s.id AND r.rev = s.rev WHERE s.id = ?`, id);
    return r ? this.rowToSlide(r) : null;
  }

  /** Conteúdo exato de uma revisão (o que o Display mostra). */
  getSlideRevision(id: string, rev: number): Slide | null {
    const r = this.get(
      `SELECT s.id, s.service_id, s.position, ? AS rev, s.note, s.moment_id, s.stage_note, r.content
         FROM slide s JOIN slide_revision r ON r.slide_id = s.id AND r.rev = ? WHERE s.id = ?`, rev, rev, id);
    return r ? this.rowToSlide(r) : null;
  }

  addSlides(serviceId: string, contents: SlideContentInput[], notes: string[] = [], momentId: string | null = null): Slide[] {
    return this.tx(() => {
      const max = this.get('SELECT COALESCE(MAX(position), -1) AS m FROM slide WHERE service_id = ? AND deleted_at IS NULL', serviceId);
      let pos = Number(max?.m ?? -1) + 1;
      const created: string[] = [];
      contents.forEach((c, i) => {
        const content = SlideContent.parse(c);
        const id = uuidv7();
        const t = now();
        this.run('INSERT INTO slide(id,service_id,position,rev,note,created_at,updated_at) VALUES (?,?,?,?,?,?,?)', id, serviceId, pos++, 1, notes[i] ?? '', t, t);
        this.run('INSERT INTO slide_revision(slide_id,rev,content,created_at) VALUES (?,?,?,?)', id, 1, JSON.stringify(content), t);
        created.push(id);
      });
      if (momentId) this.assignSlides(momentId, created);
      this.touchService(serviceId);
      return created.map((id) => this.getSlide(id)!);
    });
  }

  /** Cria nova revisão se o conteúdo mudou. Devolve o slide atualizado. */
  updateSlide(id: string, content: SlideContentInput): Slide {
    return this.tx(() => {
      const cur = this.getSlide(id);
      if (!cur) throw new Error('slide_not_found');
      const next = SlideContent.parse(content);
      if (JSON.stringify(next) === JSON.stringify(cur.content)) return cur;
      const rev = cur.rev + 1;
      const t = now();
      this.run('INSERT INTO slide_revision(slide_id,rev,content,created_at) VALUES (?,?,?,?)', id, rev, JSON.stringify(next), t);
      this.run('UPDATE slide SET rev = ?, updated_at = ? WHERE id = ?', rev, t, id);
      this.touchService(cur.serviceId);
      return this.getSlide(id)!;
    });
  }

  /** Notas privadas gravadas em transação (correção do problema #3). */
  setNote(id: string, note: string) {
    this.run('UPDATE slide SET note = ?, updated_at = ? WHERE id = ?', note.slice(0, 5000), now(), id);
  }

  // ───────── Bíblia ─────────
  private rowToBible(r: Row): BibleTranslation {
    return {
      id: r.id as string, name: r.name as string, abbreviation: r.abbreviation as string, language: r.language as string,
      license: r.license as BibleTranslation['license'], licenseNote: r.license_note as string, source: r.source as string,
      verseCount: Number(r.verse_count), installedAt: r.installed_at as string,
    };
  }
  listBibles(): BibleTranslation[] { return this.all('SELECT * FROM bible_translation ORDER BY language, abbreviation').map((r) => this.rowToBible(r)); }
  getBible(id: string): BibleTranslation | null { const r = this.get('SELECT * FROM bible_translation WHERE id = ?', id); return r ? this.rowToBible(r) : null; }

  /** Instala (ou, com `replace`, substitui) uma tradução inteira numa só transação: ou fica completa ou não fica nada. */
  installBible(meta: BibleInstallMeta, verses: BibleVerseDto[], replace = false): BibleTranslation {
    return this.tx(() => {
      if (this.getBible(meta.id)) {
        if (!replace) throw new Error('bible_exists');
        this.deleteBible(meta.id);
      }
      this.run('INSERT INTO bible_translation(id,name,abbreviation,language,license,license_note,source,verse_count,installed_at) VALUES (?,?,?,?,?,?,?,?,?)',
        meta.id, meta.name, meta.abbreviation, meta.language, meta.license, meta.licenseNote, meta.source, verses.length, now());
      const insV = this.raw.prepare('INSERT INTO bible_verse(translation_id,book,chapter,verse,text) VALUES (?,?,?,?,?)');
      const insF = this.raw.prepare('INSERT INTO bible_fts(text,translation_id,book,chapter,verse) VALUES (?,?,?,?,?)');
      for (const v of verses) {
        insV.run(meta.id, v.book, v.chapter, v.verse, v.text);
        insF.run(v.text, meta.id, v.book, v.chapter, v.verse);
      }
      return this.getBible(meta.id)!;
    });
  }
  deleteBible(id: string): boolean {
    return this.tx(() => {
      this.run('DELETE FROM bible_fts WHERE translation_id = ?', id);
      return Number(this.run('DELETE FROM bible_translation WHERE id = ?', id).changes) > 0;
    });
  }
  /** Versículos de uma referência, por ordem de leitura e sem repetidos (intervalos sobrepostos). */
  bibleVerses(id: string, book: number, ranges: BibleRangeLike[]): BibleVerseDto[] {
    const seen = new Set<string>();
    const out: BibleVerseDto[] = [];
    for (const r of ranges) {
      const rows = this.all(
        'SELECT book, chapter, verse, text FROM bible_verse WHERE translation_id = ? AND book = ? AND (chapter, verse) >= (?, ?) AND (chapter, verse) <= (?, ?) ORDER BY chapter, verse',
        id, book, r.from.c, r.from.v, r.to.c, r.to.v);
      for (const x of rows) {
        const k = `${x.chapter}:${x.verse}`;
        if (seen.has(k)) continue;
        seen.add(k);
        out.push({ book: Number(x.book), chapter: Number(x.chapter), verse: Number(x.verse), text: x.text as string });
      }
    }
    return out.sort((a, b) => a.chapter - b.chapter || a.verse - b.verse);
  }
  /** Pesquisa por palavras (sem acentos/maiúsculas); a última palavra é prefixo. Nunca interpreta sintaxe FTS do utilizador. */
  bibleSearch(id: string, query: string, limit = 50): BibleVerseDto[] {
    const words = query.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).slice(0, 8);
    if (!words.length) return [];
    const q = words.map((w, i) => (i === words.length - 1 && w.length >= 2 ? `"${w}"*` : `"${w}"`)).join(' ');
    return this.all(
      'SELECT book, chapter, verse, text FROM bible_fts WHERE bible_fts MATCH ? AND translation_id = ? ORDER BY rank LIMIT ?',
      q, id, Math.max(1, Math.min(200, Math.trunc(limit))),
    ).map((x) => ({ book: Number(x.book), chapter: Number(x.chapter), verse: Number(x.verse), text: x.text as string }));
  }

  /** Nota autorizada para o palco (monitor de palco); independente da nota privada. */
  setStageNote(id: string, note: string) {
    this.run('UPDATE slide SET stage_note = ?, updated_at = ? WHERE id = ?', note.slice(0, 2000), now(), id);
  }

  removeSlide(id: string) {
    this.tx(() => {
      const s = this.getSlide(id);
      if (!s) return;
      this.run('UPDATE slide SET deleted_at = ? WHERE id = ?', now(), id);
      this.compact(s.serviceId);
      this.touchService(s.serviceId);
    });
  }

  reorderSlides(serviceId: string, orderedIds: string[]) {
    this.tx(() => {
      const existing = this.listSlides(serviceId).map((s) => s.id);
      if (existing.length !== orderedIds.length || !existing.every((x) => orderedIds.includes(x))) {
        throw new Error('reorder_mismatch');
      }
      orderedIds.forEach((id, i) => this.run('UPDATE slide SET position = ? WHERE id = ?', i, id));
      this.normalizeOrder(serviceId); // um slide não atravessa a fronteira de um momento por arrasto
      this.touchService(serviceId);
    });
  }

  // ─────────── Momentos (Beamly Flow) ───────────
  private rowToMoment(r: Row): Moment {
    return Moment.parse({
      id: r.id, serviceId: r.service_id, position: Number(r.position), kind: r.kind, title: r.title, responsible: r.responsible,
      notes: r.notes, plannedSeconds: Number(r.planned_seconds), state: r.state,
    });
  }
  listMoments(serviceId: string): Moment[] {
    return this.all('SELECT * FROM moment WHERE service_id = ? AND deleted_at IS NULL ORDER BY position', serviceId).map((r) => this.rowToMoment(r));
  }
  getMoment(id: string): Moment | null {
    const r = this.get('SELECT * FROM moment WHERE id = ? AND deleted_at IS NULL', id);
    return r ? this.rowToMoment(r) : null;
  }
  createMoment(serviceId: string, input: MomentInput): Moment {
    if (!this.getService(serviceId)) throw new Error('service_not_found');
    const v = MomentInput.parse(input);
    const id = uuidv7(); const t = now();
    const max = this.get('SELECT COALESCE(MAX(position), -1) AS m FROM moment WHERE service_id = ? AND deleted_at IS NULL', serviceId);
    this.run('INSERT INTO moment(id,service_id,position,kind,title,responsible,notes,planned_seconds,state,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      id, serviceId, Number(max?.m ?? -1) + 1, v.kind, v.title, v.responsible, v.notes, v.plannedSeconds, 'pending', t, t);
    this.normalizeOrder(serviceId);
    return this.getMoment(id)!;
  }
  updateMoment(id: string, patch: MomentPatch): Moment {
    const cur = this.getMoment(id);
    if (!cur) throw new Error('moment_not_found');
    const p = MomentPatch.parse(patch);
    const n = { ...cur, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) } as Moment;
    this.run('UPDATE moment SET kind=?, title=?, responsible=?, notes=?, planned_seconds=?, state=?, updated_at=? WHERE id=?',
      n.kind, n.title, n.responsible, n.notes, n.plannedSeconds, n.state, now(), id);
    return this.getMoment(id)!;
  }
  reorderMoments(serviceId: string, orderedIds: string[]) {
    this.tx(() => {
      const existing = this.listMoments(serviceId).map((m) => m.id);
      if (existing.length !== orderedIds.length || !existing.every((x) => orderedIds.includes(x))) throw new Error('reorder_mismatch');
      orderedIds.forEach((id, i) => this.run('UPDATE moment SET position = ? WHERE id = ?', i, id));
      this.normalizeOrder(serviceId); // os slides acompanham a ordem dos momentos
      this.touchService(serviceId);
    });
  }
  /** Apaga o momento (nunca os slides: ficam "sem momento"). */
  deleteMoment(id: string) {
    this.tx(() => {
      const m = this.getMoment(id);
      if (!m) return;
      this.run('UPDATE slide SET moment_id = NULL WHERE moment_id = ?', id);
      this.run('UPDATE moment SET deleted_at = ? WHERE id = ?', now(), id);
      this.compactMoments(m.serviceId);
      this.normalizeOrder(m.serviceId);
      this.touchService(m.serviceId);
    });
  }
  /** Põe slides num momento (ou fora de qualquer, com null), no fim do bloco. */
  assignSlides(momentId: string | null, slideIds: string[]) {
    this.tx(() => {
      const m = momentId ? this.getMoment(momentId) : null;
      if (momentId && !m) throw new Error('moment_not_found');
      let serviceId = m?.serviceId ?? null;
      slideIds.forEach((sid, i) => {
        const s = this.getSlide(sid);
        if (!s) throw new Error('slide_not_found');
        if (serviceId && s.serviceId !== serviceId) throw new Error('service_mismatch');
        serviceId = s.serviceId;
        // posição grande ⇒ ordena no fim do bloco; normalizeOrder volta a numerar
        this.run('UPDATE slide SET moment_id = ?, position = ? WHERE id = ?', momentId, 1_000_000 + i, sid);
      });
      if (serviceId) { this.normalizeOrder(serviceId); this.touchService(serviceId); }
    });
  }
  private compactMoments(serviceId: string) {
    this.listMoments(serviceId).forEach((m, i) => this.run('UPDATE moment SET position = ? WHERE id = ?', i, m.id));
  }
  /**
   * Invariante do Flow: a lista de slides é a concatenação dos momentos, pela ordem deles, seguida dos
   * slides sem momento. Dentro de um momento mantém-se a ordem relativa.
   */
  normalizeOrder(serviceId: string) {
    const rows = this.all(
      `SELECT s.id FROM slide s LEFT JOIN moment m ON m.id = s.moment_id AND m.deleted_at IS NULL
        WHERE s.service_id = ? AND s.deleted_at IS NULL
        ORDER BY CASE WHEN m.id IS NULL THEN 1 ELSE 0 END, m.position, s.position, s.id`, serviceId);
    rows.forEach((r, i) => this.run('UPDATE slide SET position = ? WHERE id = ?', i, r.id as string));
  }

  private compact(serviceId: string) {
    this.listSlides(serviceId).forEach((s, i) => this.run('UPDATE slide SET position = ? WHERE id = ?', i, s.id));
  }

  private touchService(id: string) { this.run('UPDATE service SET updated_at = ? WHERE id = ?', now(), id); }

  // ─────────── Biblioteca ───────────
  listLibrary(): LibraryItem[] {
    return this.all('SELECT * FROM library_item WHERE deleted_at IS NULL ORDER BY title COLLATE NOCASE').map((r) => ({
      id: r.id as string, kind: r.kind as LibraryItem['kind'], title: r.title as string,
      contents: (JSON.parse(r.contents as string) as unknown[]).map((c) => SlideContent.parse(c)),
      createdAt: r.created_at as string, updatedAt: r.updated_at as string,
    }));
  }

  /** Guarda os slides completos, incluindo o fundo (correção do problema #4). */
  saveLibraryItem(input: { kind: LibraryItem['kind']; title: string; contents: SlideContentInput[] }, id = uuidv7()): LibraryItem {
    const contents = input.contents.map((c) => SlideContent.parse(c));
    const t = now();
    this.run('INSERT INTO library_item(id,kind,title,contents,created_at,updated_at) VALUES (?,?,?,?,?,?)', id, input.kind, input.title.trim() || 'Sem título', JSON.stringify(contents), t, t);
    return this.listLibrary().find((x) => x.id === id)!;
  }

  deleteLibraryItem(id: string) { this.run('UPDATE library_item SET deleted_at = ? WHERE id = ?', now(), id); }

  // ─────────── Biblioteca musical ───────────
  private songFromRow(r: Row): Song {
    return {
      id: r.id as string, title: r.title as string, authors: r.authors as string, copyright: r.copyright as string, ccli: r.ccli as string,
      key: r.song_key as string, themes: JSON.parse(r.themes as string) as string[], notes: r.notes as string, source: r.source as string,
      sections: JSON.parse(r.sections as string) as Song['sections'], arrangements: JSON.parse(r.arrangements as string) as Song['arrangements'],
      favorite: (r.favorite as number) === 1, useCount: (r.use_count as number | null) ?? 0, lastUsedAt: (r.last_used as string | null) ?? null,
      createdAt: r.created_at as string, updatedAt: r.updated_at as string,
    };
  }

  private static readonly SONG_SELECT = `SELECT s.*, (SELECT COUNT(*) FROM song_use u WHERE u.song_id = s.id) AS use_count,
      (SELECT MAX(used_at) FROM song_use u WHERE u.song_id = s.id) AS last_used FROM song s`;

  listSongs(): Song[] {
    return this.all(`${BeamlyDb.SONG_SELECT} WHERE s.deleted_at IS NULL ORDER BY s.title COLLATE NOCASE`).map((r) => this.songFromRow(r));
  }

  getSong(id: string): Song | null {
    const r = this.get(`${BeamlyDb.SONG_SELECT} WHERE s.id = ? AND s.deleted_at IS NULL`, id);
    return r ? this.songFromRow(r) : null;
  }

  /** Cria uma música (valida com o esquema partilhado). */
  createSong(input: SongInputType, id = uuidv7()): Song {
    const s = SongInput.parse(input);
    const t = now();
    this.run(
      `INSERT INTO song(id,title,authors,copyright,ccli,song_key,themes,notes,source,sections,arrangements,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, s.title, s.authors, s.copyright, s.ccli, s.key, JSON.stringify(s.themes), s.notes, s.source, JSON.stringify(s.sections), JSON.stringify(s.arrangements), t, t,
    );
    return this.getSong(id)!;
  }

  updateSong(id: string, input: SongInputType): Song | null {
    if (!this.getSong(id)) return null;
    const s = SongInput.parse(input);
    this.run(
      `UPDATE song SET title=?,authors=?,copyright=?,ccli=?,song_key=?,themes=?,notes=?,source=?,sections=?,arrangements=?,updated_at=? WHERE id=?`,
      s.title, s.authors, s.copyright, s.ccli, s.key, JSON.stringify(s.themes), s.notes, s.source, JSON.stringify(s.sections), JSON.stringify(s.arrangements), now(), id,
    );
    return this.getSong(id);
  }

  setSongFavorite(id: string, favorite: boolean): boolean {
    if (!this.getSong(id)) return false;
    this.run('UPDATE song SET favorite = ? WHERE id = ?', favorite ? 1 : 0, id);
    return true;
  }

  deleteSong(id: string) { this.run('UPDATE song SET deleted_at = ? WHERE id = ?', now(), id); }

  recordSongUse(songId: string, serviceId: string | null) {
    this.run('INSERT INTO song_use(song_id, service_id, used_at) VALUES (?,?,?)', songId, serviceId, now());
  }

  songHistory(songId: string, limit = 20): Array<{ serviceId: string | null; serviceName: string | null; usedAt: string }> {
    return this.all(
      `SELECT u.service_id, u.used_at, sv.name FROM song_use u LEFT JOIN service sv ON sv.id = u.service_id AND sv.deleted_at IS NULL WHERE u.song_id = ? ORDER BY u.id DESC LIMIT ?`,
      songId, limit,
    ).map((r) => ({ serviceId: r.service_id as string | null, serviceName: (r.name as string | null) ?? null, usedAt: r.used_at as string }));
  }

  /** Uma vez: os louvores antigos da biblioteca (slides soltos) passam a músicas com uma secção por slide. */
  migrateLegacySongs() {
    if (this.getSetting<boolean>('songs.legacyMigrated', false)) return;
    for (const it of this.listLibrary().filter((x) => x.kind === 'song')) {
      const sections = it.contents.map((c, i) => ({ id: `s${i + 1}`, kind: 'verse' as const, label: `Estrofe ${i + 1}`, text: c.text.slice(0, 5000) })).filter((s) => s.text.trim());
      if (sections.length === 0 || sections.length > 60) continue;
      this.createSong({ title: it.title, source: 'biblioteca anterior', sections });
      this.deleteLibraryItem(it.id);
    }
    this.setSetting('songs.legacyMigrated', true);
  }

  // ─────────── Media ───────────
  registerMedia(m: { hash: string; mime: string; size: number; originalName: string; credit?: string; creditUrl?: string }) {
    this.run('INSERT OR IGNORE INTO media_asset(hash,mime,size,original_name,created_at) VALUES (?,?,?,?,?)', m.hash, m.mime, m.size, m.originalName.slice(0, 200), now());
    // O crédito acrescenta-se a um ficheiro já existente (mesma imagem enviada à mão antes), sem apagar um crédito que já lá esteja.
    if (m.credit) this.run("UPDATE media_asset SET credit = ?, credit_url = ? WHERE hash = ? AND credit = ''", m.credit.slice(0, 200), (m.creditUrl ?? '').slice(0, 300), m.hash);
  }
  getMedia(hash: string): MediaRow | null {
    const r = this.get('SELECT * FROM media_asset WHERE hash = ?', hash);
    return r ? { hash: r.hash as string, mime: r.mime as string, size: Number(r.size), originalName: r.original_name as string, createdAt: r.created_at as string, credit: r.credit as string, creditUrl: r.credit_url as string } : null;
  }
  listMedia(): MediaRow[] {
    return this.all('SELECT * FROM media_asset ORDER BY created_at DESC').map((r) => ({
      hash: r.hash as string, mime: r.mime as string, size: Number(r.size), originalName: r.original_name as string, createdAt: r.created_at as string,
      credit: r.credit as string, creditUrl: r.credit_url as string,
    }));
  }

  // ─────────── Dispositivos e emparelhamento ───────────
  /** Cria um dispositivo e devolve o token em claro UMA vez; na BD fica só o hash. */
  createDevice(role: Role, name: string, ttlHours: number | null = null): { device: DeviceRow; token: string } {
    const token = newToken();
    const id = uuidv7();
    const expiresAt = ttlHours ? new Date(Date.now() + ttlHours * 3_600_000).toISOString() : null;
    this.run('INSERT INTO device(id,name,role,token_hash,created_at,expires_at) VALUES (?,?,?,?,?,?)', id, name.slice(0, 80) || role, role, sha256(token), now(), expiresAt);
    return { device: this.getDevice(id)!, token };
  }
  getDevice(id: string): DeviceRow | null {
    const r = this.get('SELECT * FROM device WHERE id = ?', id);
    return r ? this.rowToDevice(r) : null;
  }
  private rowToDevice(r: Row): DeviceRow {
    return { id: r.id as string, name: r.name as string, role: Role.parse(r.role), createdAt: r.created_at as string, lastSeenAt: (r.last_seen_at as string) ?? null, revokedAt: (r.revoked_at as string) ?? null, expiresAt: (r.expires_at as string) ?? null };
  }
  listDevices(): DeviceRow[] { return this.all('SELECT * FROM device ORDER BY created_at DESC').map((r) => this.rowToDevice(r)); }
  /** Valida um token (hash) e atualiza last_seen. Devolve null se inexistente ou revogado. */
  authenticate(token: string): DeviceRow | null {
    const r = this.get('SELECT * FROM device WHERE token_hash = ? AND revoked_at IS NULL', sha256(token));
    if (!r) return null;
    if (r.expires_at && (r.expires_at as string) < now()) return null; // sessão expirada
    this.run('UPDATE device SET last_seen_at = ? WHERE id = ?', now(), r.id as string);
    return this.rowToDevice(r);
  }
  revokeDevice(id: string) { this.run('UPDATE device SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', now(), id); }
  renameDevice(id: string, name: string) { this.run('UPDATE device SET name = ? WHERE id = ?', name.slice(0, 80), id); }

  /** Código de emparelhamento de uso único, com expiração. */
  createPairing(role: Role, name: string, ttlSeconds = 120, deviceTtlHours: number | null = null): { code: string; expiresAt: string } {
    const code = newCode();
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
    this.run('INSERT INTO pairing(code_hash,role,name,expires_at,device_ttl_hours) VALUES (?,?,?,?,?)', sha256(code), role, name.slice(0, 80), expiresAt, deviceTtlHours);
    return { code, expiresAt };
  }
  /** Anula os códigos ainda por usar. */
  expirePairings() { this.run('UPDATE pairing SET used_at = ? WHERE used_at IS NULL', now()); }
  /** Consome o código (uma só vez). Devolve o novo dispositivo com token, ou null. */
  redeemPairing(code: string): { device: DeviceRow; token: string } | null {
    return this.tx(() => {
      const r = this.get('SELECT * FROM pairing WHERE code_hash = ? AND used_at IS NULL', sha256(code));
      if (!r || (r.expires_at as string) < now()) return null;
      this.run('UPDATE pairing SET used_at = ? WHERE code_hash = ?', now(), r.code_hash as string);
      return this.createDevice(Role.parse(r.role), r.name as string, (r.device_ttl_hours as number | null) ?? null);
    });
  }

  // ─────────── Estado ao vivo (durável) ───────────
  loadLiveState(): LiveState | null {
    const r = this.get('SELECT json FROM live_state WHERE id = 1');
    if (!r) return null;
    const parsed = LiveState.safeParse(JSON.parse(r.json as string));
    return parsed.success ? parsed.data : initialLiveState();
  }
  saveLiveState(state: LiveState) {
    this.run('INSERT INTO live_state(id,json,updated_at) VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at', JSON.stringify(state), now());
  }
  appendLiveEvent(type: string, payload: unknown) {
    this.run('INSERT INTO live_event(at,type,payload) VALUES (?,?,?)', now(), type, JSON.stringify(payload));
    // mantém o journal pequeno
    this.run('DELETE FROM live_event WHERE seq <= (SELECT MAX(seq) FROM live_event) - 5000');
  }

  // ─────────── Definições ───────────
  getSetting<T = unknown>(key: string, fallback: T): T {
    const r = this.get('SELECT value FROM settings WHERE key = ?', key);
    return r ? (JSON.parse(r.value as string) as T) : fallback;
  }
  setSetting(key: string, value: unknown) {
    this.run('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
  }
}
