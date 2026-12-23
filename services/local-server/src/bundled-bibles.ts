import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { bibleId, parseBibleFile } from '@beamly/core';
import type { BeamlyDb } from '@beamly/database';

const Manifest = z.array(z.object({
  file: z.string().regex(/^[\w.-]+$/),
  name: z.string().min(1).max(120), abbreviation: z.string().min(1).max(16), language: z.string().min(2).max(12),
  /** Só domínio público ou licença aberta: textos com direitos de autor nunca vêm incluídos. */
  license: z.enum(['public-domain', 'open']),
  licenseNote: z.string().max(300).default(''), source: z.string().max(300).default(''),
}));

/**
 * Instala as Bíblias incluídas na app (domínio público), uma única vez cada.
 * Registado em `bible.bundled`: se o utilizador a apagar, não volta a ser reinstalada.
 * Nunca lança: uma falha aqui não pode impedir o arranque nem o culto.
 */
export function installBundledBibles(db: BeamlyDb, dir: string): { installed: string[]; errors: string[] } {
  const res = { installed: [] as string[], errors: [] as string[] };
  try {
    const mf = join(dir, 'manifest.json');
    if (!existsSync(mf)) return res;
    const manifest = Manifest.parse(JSON.parse(readFileSync(mf, 'utf8')));
    const done = new Set(db.getSetting<string[]>('bible.bundled', []));
    for (const m of manifest) {
      const id = bibleId(m.abbreviation, m.language);
      if (done.has(id) || db.getBible(id)) { done.add(id); continue; }
      try {
        const parsed = parseBibleFile(readFileSync(join(dir, m.file), 'utf8'));
        db.installBible({ id, name: m.name, abbreviation: m.abbreviation, language: m.language, license: m.license, licenseNote: m.licenseNote, source: m.source }, parsed.verses);
        done.add(id);
        res.installed.push(id);
      } catch (e) { res.errors.push(`${m.file}: ${(e as Error).message}`); }
    }
    db.setSetting('bible.bundled', [...done]);
  } catch (e) { res.errors.push((e as Error).message); }
  return res;
}
