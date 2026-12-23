import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SlideContentInput, SlideKind } from '@beamly/protocol';
import type { BeamlyDb } from './db';

export interface ImportReport {
  services: number;
  slides: number;
  libraryItems: number;
  skipped: number;
  warnings: string[];
}

interface V0Slide { id?: string; type?: string; title?: string; text?: string; reference?: string; groupLabel?: string; note?: string; backgroundImage?: string | null }
interface V0Session { id: string; name?: string; slides?: V0Slide[] }
interface V0Library { id: string; type?: string; title?: string; rawText?: string; reference?: string; text?: string }

const KINDS: SlideKind[] = ['song', 'verse', 'topic', 'notice'];
const clip = (s: unknown, n: number) => String(s ?? '').slice(0, n);

function readJsonArray<T>(file: string, warnings: string[]): T[] {
  if (!existsSync(file)) return [];
  try {
    const data = JSON.parse(readFileSync(file, 'utf-8'));
    return Array.isArray(data) ? (data as T[]) : [];
  } catch {
    warnings.push(`${file}: JSON ilegível; ignorado (o ficheiro original não foi alterado).`);
    return [];
  }
}

/**
 * Importa data/sessions.json e data/library.json do protótipo v0.
 * - SOMENTE LEITURA sobre a origem. Nunca altera nem apaga os ficheiros v0.
 * - Idempotente: `import_map` impede duplicar ao repetir a importação.
 * - Fundos v0 eram URLs externas (CDN); `resolveBackground` pode descarregá-los para o media store.
 *   Sem ele, o slide é importado sem fundo e fica um aviso no relatório.
 */
export async function importLegacyV0(
  db: BeamlyDb,
  dataDir: string,
  resolveBackground?: (url: string) => Promise<string | null>,
): Promise<ImportReport> {
  const report: ImportReport = { services: 0, slides: 0, libraryItems: 0, skipped: 0, warnings: [] };
  const mapped = (source: string, legacy: string) =>
    (db.raw.prepare('SELECT new_id FROM import_map WHERE source = ? AND legacy_id = ?').get(source, legacy) as { new_id: string } | undefined)?.new_id;
  const remember = (source: string, legacy: string, id: string) =>
    db.raw.prepare('INSERT OR IGNORE INTO import_map(source,legacy_id,new_id) VALUES (?,?,?)').run(source, legacy, id);

  const bgCache = new Map<string, string | null>();
  const background = async (url?: string | null): Promise<string | null> => {
    if (!url) return null;
    if (bgCache.has(url)) return bgCache.get(url)!;
    let hash: string | null = null;
    if (resolveBackground) {
      try { hash = await resolveBackground(url); } catch { hash = null; }
    }
    if (!hash) report.warnings.push(`Fundo externo não importado (sem rede/permissão): ${url}`);
    bgCache.set(url, hash);
    return hash;
  };

  const toContent = async (s: V0Slide): Promise<SlideContentInput> => ({
    kind: KINDS.includes(s.type as SlideKind) ? (s.type as SlideKind) : 'topic',
    title: clip(s.title, 200),
    text: clip(s.text, 5000),
    reference: s.reference ? clip(s.reference, 200) : null,
    groupLabel: s.groupLabel ? clip(s.groupLabel, 200) : null,
    backgroundMediaId: await background(s.backgroundImage),
  });

  for (const sess of readJsonArray<V0Session>(join(dataDir, 'sessions.json'), report.warnings)) {
    if (!sess?.id) { report.skipped++; continue; }
    if (mapped('v0:session', sess.id)) { report.skipped++; continue; }
    const contents: SlideContentInput[] = [];
    const notes: string[] = [];
    for (const s of sess.slides ?? []) { contents.push(await toContent(s)); notes.push(clip(s.note, 5000)); }
    db.tx(() => {
      const service = db.createService(clip(sess.name, 200) || 'Sessão importada');
      db.addSlides(service.id, contents, notes);
      remember('v0:session', sess.id, service.id);
    });
    report.services++;
    report.slides += contents.length;
  }

  for (const item of readJsonArray<V0Library>(join(dataDir, 'library.json'), report.warnings)) {
    if (!item?.id) { report.skipped++; continue; }
    if (mapped('v0:library', item.id)) { report.skipped++; continue; }
    let contents: SlideContentInput[];
    let kind: 'song' | 'verse' = 'verse';
    if (item.type === 'song') {
      kind = 'song';
      const blocks = clip(item.rawText, 20000).split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
      contents = blocks.map((b, i) => ({ kind: 'song' as const, title: `Bloco ${i + 1}`, text: b.slice(0, 5000), reference: null, groupLabel: clip(item.title, 200), backgroundMediaId: null }));
    } else {
      contents = [{ kind: 'verse', title: clip(item.reference ?? item.title, 200), text: clip(item.text, 5000), reference: item.reference ? clip(item.reference, 200) : null, groupLabel: null, backgroundMediaId: null }];
    }
    if (contents.length === 0) { report.skipped++; continue; }
    db.tx(() => {
      const saved = db.saveLibraryItem({ kind, title: clip(item.title, 200) || 'Importado', contents });
      remember('v0:library', item.id, saved.id);
    });
    report.libraryItems++;
  }
  return report;
}
