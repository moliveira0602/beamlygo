/**
 * Leitor de Bíblias no formato SQLite do OpenLP (tabelas metadata, book, verse) → JSON "beamly-bible-1".
 * Lógica pura sobre um objeto com `prepare().all()` (node:sqlite), para ser testada sem Electron.
 * O ficheiro é tratado como dados não confiáveis: só leitura, só estas três tabelas, sem executar nada dele.
 */
export interface SqlReader { prepare(sql: string): { all(): Record<string, unknown>[] } }

export class OpenLpError extends Error { constructor(readonly code: string, msg?: string) { super(msg ?? code); } }

export function openLpToBeamlyJson(db: SqlReader, fileBase: string): string {
  const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => String(r.name)));
  for (const t of ['metadata', 'book', 'verse']) if (!tables.has(t)) throw new OpenLpError('unknown_format', `tabela "${t}" em falta`);
  const meta = Object.fromEntries(db.prepare('SELECT key, value FROM metadata').all().map((r) => [String(r.key), String(r.value ?? '')]));
  const rows = db.prepare('SELECT b.book_reference_id AS book, v.chapter AS chapter, v.verse AS verse, v.text AS text FROM verse v JOIN book b ON b.id = v.book_id ORDER BY b.book_reference_id, v.chapter, v.verse').all();
  const books: Record<string, Record<string, Record<string, string>>> = {};
  let n = 0;
  for (const r of rows) {
    const b = Number(r.book), c = Number(r.chapter), v = Number(r.verse);
    const text = typeof r.text === 'string' ? r.text.trim() : '';
    if (!Number.isInteger(b) || b < 1 || b > 66 || !Number.isInteger(c) || c < 1 || !Number.isInteger(v) || v < 1 || !text) continue;
    ((books[String(b)] ??= {})[String(c)] ??= {})[String(v)] = text;
    n++;
  }
  if (!n) throw new OpenLpError('no_verses');
  const abbreviation = fileBase.replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 16) || 'BIBLE';
  return JSON.stringify({ format: 'beamly-bible-1', name: (meta.name ?? '').slice(0, 120) || abbreviation, abbreviation, language: 'pt', source: 'SQLite (OpenLP) importado pelo utilizador', books });
}
