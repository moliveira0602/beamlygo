import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, ListPlus, Music, Plus, Save, Search, Star, Trash2, Upload, X, FileArchive, FolderOpen } from 'lucide-react';
import { fileEntry, isSongFile, songPreview, zipEntries, type PackEntry } from '@beamly/core';
import { findDuplicateGroups, stripChords } from '@beamly/core';
import type { Song, SongInput, SongSection, SongSectionKind } from '@beamly/protocol';
import { api, ApiError, type SongHistoryRow, type SongImportReport } from '../api';
import { useSafe, useStore, useT } from '../store';
import { EmptyState, Ic, Modal } from '../ui';

const KINDS: SongSectionKind[] = ['verse', 'chorus', 'prechorus', 'bridge', 'intro', 'outro', 'tag', 'other'];
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

type Filter = 'all' | 'fav' | 'recent' | 'used' | 'dups';

interface Hit { song: Song; score: number; snippet: string | null }

/** Pesquisa local (sem acentos): título pesa mais que autor, que pesa mais que a letra. Todas as palavras têm de aparecer. */
function searchSongs(songs: Song[], q: string): Hit[] {
  const tokens = fold(q).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return songs.map((song) => ({ song, score: 0, snippet: null }));
  const out: Hit[] = [];
  for (const song of songs) {
    const title = fold(song.title); const authors = fold(song.authors); const themes = fold(song.themes.join(' '));
    const lyrics = fold(song.sections.map((s) => stripChords(s.text)).join('\n'));
    const all = `${title}\n${authors}\n${themes}\n${lyrics}`;
    if (!tokens.every((tk) => all.includes(tk))) continue;
    let score = 1;
    if (title.includes(tokens.join(' '))) score = 4;
    else if (tokens.every((tk) => title.includes(tk))) score = 3;
    else if (tokens.every((tk) => `${title} ${authors}`.includes(tk))) score = 2;
    let snippet: string | null = null;
    if (score < 3) {
      const line = song.sections.flatMap((s) => stripChords(s.text).split('\n')).find((l) => fold(l).includes(tokens[0]!));
      snippet = line ? line.trim().slice(0, 90) : null;
    }
    out.push({ song, score, snippet });
  }
  return out.sort((a, b) => b.score - a.score || a.song.title.localeCompare(b.song.title));
}

const blankDraft = (): SongInput => ({ title: '', authors: '', copyright: '', ccli: '', key: '', themes: [], notes: '', source: '', sections: [{ id: 's1', kind: 'verse', label: 'Verso 1', text: '' }], arrangements: [] });
const toDraft = (s: Song): SongInput => ({ title: s.title, authors: s.authors, copyright: s.copyright, ccli: s.ccli, key: s.key, themes: s.themes, notes: s.notes, source: s.source, sections: s.sections, arrangements: s.arrangements });
const nextId = (ids: string[]) => `s${Math.max(0, ...ids.map((i) => Number(i.replace(/\D/g, '')) || 0)) + 1}`;

export function FavoriteStar({ song, size = 16 }: { song: Song; size?: number }) {
  const t = useT();
  const refresh = useStore((s) => s.refresh);
  return (
    <button className="btn btn-ghost" style={{ padding: 4, color: song.favorite ? '#f5b942' : undefined }} aria-pressed={song.favorite} data-testid="song-fav"
      title={song.favorite ? t('song.unfavorite') : t('song.favorite')} aria-label={song.favorite ? t('song.unfavorite') : t('song.favorite')}
      onClick={async (e) => { e.stopPropagation(); await api.favoriteSong(song.id, !song.favorite); await refresh('songs'); }}>
      <Star size={size} fill={song.favorite ? 'currentColor' : 'none'} />
    </button>
  );
}

// ───────────────────────── Editor de uma música ─────────────────────────
function SongEditor({ song, onClose, onSaved }: { song: Song | null; onClose(): void; onSaved(s: Song): void }) {
  const t = useT();
  const { serviceId, openService, notify, guarded, refresh, locale } = useStore();
  const safe = useSafe();
  const [draft, setDraft] = useState<SongInput>(() => (song ? toDraft(song) : blankDraft()));
  const [themesText, setThemesText] = useState(() => (song ? song.themes.join(', ') : ''));
  const [dupNames, setDupNames] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [arrSel, setArrSel] = useState<string>('');
  const [maxLines, setMaxLines] = useState(4);
  const [history, setHistory] = useState<SongHistoryRow[]>([]);
  const songs = useStore((s) => s.songs);

  const original = useMemo(() => JSON.stringify(song ? toDraft(song) : blankDraft()), [song]);
  const current = useMemo(() => JSON.stringify({ ...draft, themes: themesText.split(',').map((x) => x.trim()).filter(Boolean) }), [draft, themesText]);
  const dirty = current !== original;
  const sections = draft.sections as SongSection[];
  const arrangements = draft.arrangements ?? [];
  const set = (patch: Partial<SongInput>) => setDraft((d) => ({ ...d, ...patch }));

  useEffect(() => { if (song) void api.songHistory(song.id).then(setHistory).catch(() => setHistory([])); else setHistory([]); }, [song?.id, song?.useCount]);

  const setSection = (id: string, patch: Partial<SongSection>) => set({ sections: sections.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const move = (i: number, d: -1 | 1) => { const a = [...sections]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j]!, a[i]!]; set({ sections: a }); };
  const removeSection = (id: string) => {
    if (sections.length <= 1) return;
    set({ sections: sections.filter((s) => s.id !== id), arrangements: arrangements.map((a) => ({ ...a, order: a.order.filter((x) => x !== id) })).filter((a) => a.order.length > 0) });
  };
  const addSection = () => {
    const id = nextId(sections.map((s) => s.id));
    const n = sections.filter((s) => s.kind === 'verse').length + 1;
    set({ sections: [...sections, { id, kind: 'verse', label: `${t('song.kind.verse')} ${n}`, text: '' }] });
  };
  const labelOf = (id: string) => sections.find((s) => s.id === id)?.label ?? id;
  const setArr = (id: string, patch: Partial<{ name: string; order: string[] }>) => set({ arrangements: arrangements.map((a) => (a.id === id ? { ...a, ...patch } : a)) });
  const addArrangement = () => {
    const id = `a${Math.max(0, ...arrangements.map((a) => Number(a.id.replace(/\D/g, '')) || 0)) + 1}`;
    set({ arrangements: [...arrangements, { id, name: `${t('song.arrNew')} ${arrangements.length + 1}`, order: sections.map((s) => s.id) }] });
  };

  const save = async () => {
    if (!draft.title.trim() || saving) return;
    setSaving(true);
    try {
      const body: SongInput = { ...draft, title: draft.title.trim(), themes: themesText.split(',').map((x) => x.trim()).filter(Boolean) };
      const r = song ? await api.updateSong(song.id, body) : await api.createSong(body);
      setDupNames(r.duplicates.map((id) => songs.find((x) => x.id === id)?.title ?? '').filter(Boolean));
      await refresh('songs');
      notify(t('song.saved'));
      onSaved(r.song);
    } catch (e) { notify(e instanceof ApiError ? t('song.saveFailed') : String(e)); }
    finally { setSaving(false); }
  };

  const insert = async () => {
    if (!song || !serviceId || dirty) return;
    const r = await api.insertSong(song.id, { serviceId, arrangementId: arrSel || null, maxLines }).catch(() => null);
    if (!r) { notify(t('song.saveFailed')); return; }
    await Promise.all([openService(serviceId), refresh('songs')]);
    notify(t('song.inserted', { n: r.slides.length }));
  };

  const remove = async () => {
    if (!song || !window.confirm(t('song.deleteConfirm'))) return;
    if (await guarded(() => api.deleteSong(song.id))) { await refresh('songs'); onClose(); }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto p-5" data-testid="song-editor">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="flex-1" style={{ margin: 0 }}>{song ? song.title : t('song.new')}</h3>
        {song && <FavoriteStar song={song} />}
        {dirty && <span className="text-xs text-muted" data-testid="song-dirty">{t('song.dirty')}</span>}
        <button className="btn btn-primary" disabled={!draft.title.trim() || !dirty || saving} onClick={save} data-testid="song-save"><Ic icon={Save} /> {t('song.save')}</button>
        <button className="btn btn-ghost" aria-label={t('common.close')} onClick={onClose}><Ic icon={X} /></button>
      </div>
      {dupNames.length > 0 && <div className="mb-2 rounded-md border p-2 text-[13px]" style={{ borderColor: '#f5b942' }} data-testid="song-dup-warn">{t('song.dupWarn', { names: dupNames.join(', ') })}</div>}

      <div className="grid gap-x-4" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1.4fr) 90px' }}>
        <div><label className="lbl">{t('song.name')}</label><input value={draft.title} data-testid="song-title" onChange={(e) => set({ title: e.target.value })} /></div>
        <div><label className="lbl">{t('song.authors')}</label><input value={draft.authors} onChange={(e) => set({ authors: e.target.value })} /></div>
        <div><label className="lbl">{t('song.key')}</label><input value={draft.key} maxLength={12} onChange={(e) => set({ key: e.target.value })} /></div>
      </div>
      <div className="grid gap-x-4" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1.4fr)' }}>
        <div><label className="lbl">{t('song.copyright')}</label><input value={draft.copyright} onChange={(e) => set({ copyright: e.target.value })} /></div>
        <div><label className="lbl">{t('song.ccli')}</label><input value={draft.ccli} onChange={(e) => set({ ccli: e.target.value })} /></div>
      </div>
      <label className="lbl">{t('song.themes')}</label>
      <input value={themesText} onChange={(e) => setThemesText(e.target.value)} />

      <h4 className="mt-5">{t('song.sectionsTitle')}</h4>
      <div className="mb-2 text-xs text-muted">{t('song.chordsHint')}</div>
      {sections.map((s, i) => (
        <div key={s.id} className="mb-2 rounded-md border border-line bg-panel p-2" data-testid="song-section">
          <div className="mb-1 flex items-center gap-2">
            <select value={s.kind} aria-label={t('song.sectionLabel')} style={{ width: 130 }} onChange={(e) => setSection(s.id, { kind: e.target.value as SongSectionKind })}>
              {KINDS.map((k) => <option key={k} value={k}>{t(`song.kind.${k}` as 'song.kind.verse')}</option>)}
            </select>
            <input value={s.label} aria-label={t('song.sectionLabel')} className="flex-1" onChange={(e) => setSection(s.id, { label: e.target.value })} />
            <button className="btn btn-ghost" title={t('song.moveUp')} aria-label={t('song.moveUp')} disabled={i === 0} onClick={() => move(i, -1)}><Ic icon={ChevronUp} /></button>
            <button className="btn btn-ghost" title={t('song.moveDown')} aria-label={t('song.moveDown')} disabled={i === sections.length - 1} onClick={() => move(i, 1)}><Ic icon={ChevronDown} /></button>
            <button className="btn btn-ghost btn-danger" title={t('song.removeSection')} aria-label={t('song.removeSection')} disabled={sections.length <= 1} onClick={() => removeSection(s.id)}><Ic icon={Trash2} /></button>
          </div>
          <textarea rows={Math.min(10, Math.max(3, s.text.split('\n').length + 1))} value={s.text} data-testid="song-section-text" onChange={(e) => setSection(s.id, { text: e.target.value })} />
        </div>
      ))}
      <div><button className="btn" onClick={addSection} data-testid="song-add-section"><Ic icon={Plus} /> {t('song.addSection')}</button></div>

      <h4 className="mt-5">{t('song.arrTitle')}</h4>
      <p className="m-0 mb-2 text-[13px] text-muted">{t('song.arrHint')}</p>
      {arrangements.map((a) => (
        <div key={a.id} className="mb-2 rounded-md border border-line bg-panel p-2" data-testid="song-arrangement">
          <div className="mb-1 flex items-center gap-2">
            <input value={a.name} aria-label={t('song.arrName')} className="flex-1" onChange={(e) => setArr(a.id, { name: e.target.value })} />
            <button className="btn btn-ghost btn-danger" title={t('song.arrRemove')} aria-label={t('song.arrRemove')} onClick={() => set({ arrangements: arrangements.filter((x) => x.id !== a.id) })}><Ic icon={Trash2} /></button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {a.order.map((id, i) => (
              <span key={`${id}-${i}`} className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[13px]" data-testid="arr-step">
                {labelOf(id)}
                <button className="btn btn-ghost" style={{ padding: 0 }} title={t('song.arrRemoveStep')} aria-label={t('song.arrRemoveStep')} disabled={a.order.length <= 1} onClick={() => setArr(a.id, { order: a.order.filter((_, k) => k !== i) })}><X size={12} /></button>
              </span>
            ))}
            <select value="" aria-label={t('song.arrAdd')} style={{ width: 170 }} data-testid="arr-add" onChange={(e) => { if (e.target.value) setArr(a.id, { order: [...a.order, e.target.value] }); }}>
              <option value="">{t('song.arrAdd')}</option>
              {sections.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </div>
        </div>
      ))}
      <div><button className="btn" onClick={addArrangement} data-testid="song-add-arrangement" disabled={arrangements.length >= 12}><Ic icon={Plus} /> {t('song.arrNew')}</button></div>

      {song && (
        <>
          <h4 className="mt-5">{t('song.insertTitle')}</h4>
          <div className="flex flex-wrap items-end gap-3 rounded-md border border-line bg-panel p-3" data-testid="song-insert-box">
            <div style={{ minWidth: 200 }}>
              <label className="lbl" style={{ marginTop: 0 }}>{t('song.insertArr')}</label>
              <select value={arrSel} data-testid="song-arr-select" onChange={(e) => setArrSel(e.target.value)}>
                <option value="">{t('song.arrDefault')}</option>
                {song.arrangements.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <div style={{ width: 110 }}>
              <label className="lbl" style={{ marginTop: 0 }}>{t('song.maxLines')}</label>
              <input type="number" min={1} max={12} value={maxLines} onChange={(e) => setMaxLines(Math.max(1, Math.min(12, Number(e.target.value) || 4)))} />
            </div>
            <button className="btn btn-primary" onClick={insert} disabled={!serviceId || dirty} data-testid="song-insert"><Ic icon={ListPlus} /> {t('song.insert')}</button>
            {!serviceId && <span className="text-[13px] text-muted">{t('song.noService')}</span>}
          </div>

          <h4 className="mt-5">{t('song.historyTitle')}</h4>
          {history.length === 0
            ? <p className="m-0 text-[13px] text-muted" data-testid="song-history-empty">{t('song.historyNone')}</p>
            : <ul className="m-0 list-none p-0 text-[13px]" data-testid="song-history">
                {history.map((h, i) => <li key={i} className="py-0.5">{t('song.historyRow', { service: h.serviceName ?? t('song.historyGone'), date: new Date(h.usedAt).toLocaleString(locale) })}</li>)}
              </ul>}
        </>
      )}

      <h4 className="mt-5">{t('song.notes')}</h4>
      <textarea rows={2} value={draft.notes} onChange={(e) => set({ notes: e.target.value })} />
      {song && <div className="mt-4"><button className="btn btn-danger" disabled={safe.active} title={safe.active ? t('safe.locked') : undefined} onClick={remove} data-testid="song-delete"><Ic icon={Trash2} /> {t('song.delete')}</button></div>}
    </div>
  );
}

// ───────────────────────── Importação ─────────────────────────
/** Máximo de louvores por importação: mantém a lista, a deteção de repetidos e a biblioteca utilizáveis. */
const MAX_PICK = 1000;

/** A última importação fica guardada, para se poder desfazer mesmo depois de fechar a app. */
const LAST_IMPORT = 'beamly.lastSongImport';
const lastImport = (): string[] => { try { const v = JSON.parse(localStorage.getItem(LAST_IMPORT) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
type Preview = ReturnType<typeof songPreview>;

async function readPreviews(list: PackEntry[]): Promise<Array<[string, Preview]>> {
  const out: Array<[string, Preview]> = [];
  for (const e of list) {
    try { out.push([e.path, songPreview(e.name, await e.read())]); }
    catch { out.push([e.path, { text: '', likely: false }]); }
  }
  return out;
}

function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange(o: boolean): void }) {
  const t = useT();
  const refresh = useStore((s) => s.refresh);
  const fileRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement | null>(null);
  const zipRef = useRef<HTMLInputElement>(null);
  const [entries, setEntries] = useState<PackEntry[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [problem, setProblem] = useState<'' | 'song.imp.badZip' | 'song.imp.noSongs'>('');
  const [pasteTitle, setPasteTitle] = useState(''); const [paste, setPaste] = useState('');
  const [keep, setKeep] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [res, setRes] = useState<SongImportReport | null>(null);
  const [localErrors, setLocalErrors] = useState<string[]>([]);
  const [previews, setPreviews] = useState<Map<string, Preview>>(new Map());
  const [undoIds, setUndoIds] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const learn = (found: Array<[string, Preview]>) => setPreviews((p) => new Map([...p, ...found]));

  const clear = () => { setEntries([]); setPicked(new Set()); setQuery(''); };
  useEffect(() => { if (open) { clear(); setPaste(''); setPasteTitle(''); setRes(null); setKeep(false); setLocalErrors([]); setProblem(''); setNotice(''); setUndoIds(lastImport()); } }, [open]);

  /** Junta à lista. Poucos ficheiros ficam já escolhidos (menos os que não parecem letras); num pacote grande, escolhe-se. */
  const add = async (found: PackEntry[]) => {
    setProblem(found.length ? '' : 'song.imp.noSongs');
    setRes(null); setLocalErrors([]);
    const known = new Set(entries.map((e) => e.path));
    const fresh = found.filter((e) => !known.has(e.path));
    const read = fresh.length <= 300 ? await readPreviews(fresh) : [];
    learn(read);
    setEntries([...entries, ...fresh].sort((a, b) => a.name.localeCompare(b.name)));
    if (read.length) setPicked(new Set([...picked, ...read.filter(([, v]) => v.likely).map(([path]) => path)].slice(0, MAX_PICK)));
  };
  const addFiles = (list: FileList | null) => { if (list?.length) void add(Array.from(list).filter((f) => isSongFile(f.webkitRelativePath || f.name)).map(fileEntry)); };
  const addZip = async (file: File | undefined) => {
    if (!file) return;
    try { await add(await zipEntries(file)); }
    catch { setProblem('song.imp.badZip'); }
  };

  const shown = useMemo(() => { const q = fold(query.trim()); return q ? entries.filter((e) => fold(e.name).includes(q)) : entries; }, [entries, query]);
  const toggle = (path: string) => {
    const next = new Set(picked);
    if (!next.delete(path) && next.size < MAX_PICK) next.add(path);
    setPicked(next);
  };
  // pré-visualização do que está à vista
  useEffect(() => {
    const missing = shown.slice(0, 200).filter((e) => !previews.has(e.path));
    if (!missing.length) return;
    let current = true;
    void readPreviews(missing).then((found) => { if (current) learn(found); });
    return () => { current = false; };
  }, [shown, previews]);
  const pickShown = async () => {
    const list = shown.slice(0, MAX_PICK);
    const read = new Map([...previews, ...await readPreviews(list.filter((e) => !previews.has(e.path)))]);
    setPreviews(read);
    setPicked(new Set([...picked, ...list.filter((e) => read.get(e.path)?.likely).map((e) => e.path)].slice(0, MAX_PICK)));
  };
  const undo = async () => {
    if (!window.confirm(t('song.imp.undoConfirm', { n: undoIds.length }))) return;
    setBusy(true);
    try {
      const { deleted } = await api.deleteSongs(undoIds);
      localStorage.removeItem(LAST_IMPORT); setUndoIds([]); setRes(null);
      setNotice(t('song.imp.undone', { n: deleted }));
      await refresh('songs');
    } catch (e) {
      setNotice(t(e instanceof ApiError && e.status === 423 ? 'song.imp.undoBlocked' : 'song.imp.undoFailed'));
    } finally { setBusy(false); }
  };
  const total = picked.size + (paste.trim() ? 1 : 0);

  const run = async () => {
    setBusy(true); setDone(0); setRes(null); setLocalErrors([]); setNotice('');
    const sum: SongImportReport = { created: 0, duplicates: 0, errors: 0, report: [] };
    const bad: string[] = [];
    let batch: Array<{ name: string; content: string }> = paste.trim() ? [{ name: pasteTitle.trim() || 'Sem título', content: paste }] : [];
    let chars = 0;
    const send = async () => {
      if (!batch.length) return;
      const r = await api.importSongs(batch, keep);
      sum.created += r.created; sum.duplicates += r.duplicates; sum.errors += r.errors; sum.report.push(...r.report);
      setDone((d) => d + batch.length);
      batch = []; chars = 0;
    };
    try {
      for (const e of entries.filter((x) => picked.has(x.path))) {
        let content: string;
        try { content = await e.read(); } catch { bad.push(e.name); continue; }
        batch.push({ name: e.name.slice(-200), content });
        chars += content.length;
        if (batch.length >= 300 || chars >= 4_000_000) await send();
      }
      await send();
      clear(); setPaste(''); setPasteTitle('');
    } finally {
      setRes(sum); setLocalErrors(bad); setBusy(false);
      const created = sum.report.flatMap((r) => (r.status === 'created' && r.songId ? [r.songId] : [])).slice(0, MAX_PICK);
      if (created.length) { localStorage.setItem(LAST_IMPORT, JSON.stringify(created)); setUndoIds(created); }
      await refresh('songs');
    }
  };

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t('song.imp.title')} wide>
      <div data-testid="song-import-dialog">
        <p className="m-0 text-[13px] text-muted">{t('song.imp.hint')}</p>
        <p className="mb-0 mt-1 text-[13px] text-muted">{t('song.rights')}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input ref={fileRef} type="file" multiple accept=".xml,.txt,.text" hidden data-testid="song-import-files" onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
          <input ref={(el) => { folderRef.current = el; el?.setAttribute('webkitdirectory', ''); }} type="file" multiple hidden data-testid="song-import-folder" onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
          <input ref={zipRef} type="file" accept=".zip" hidden data-testid="song-import-zip" onChange={(e) => { void addZip(e.target.files?.[0]); e.target.value = ''; }} />
          <button className="btn" disabled={busy} onClick={() => fileRef.current?.click()}><Ic icon={Upload} /> {t('song.imp.files')}</button>
          <button className="btn" disabled={busy} onClick={() => folderRef.current?.click()}><Ic icon={FolderOpen} /> {t('song.imp.folder')}</button>
          <button className="btn" disabled={busy} onClick={() => zipRef.current?.click()}><Ic icon={FileArchive} /> {t('song.imp.zip')}</button>
        </div>
        {problem && <p className="mb-0 mt-2 text-[13px]" style={{ color: 'var(--color-live)' }}>{t(problem)}</p>}
        {entries.length > 0 && (
          <div className="mt-3 rounded-md border border-line p-2" data-testid="song-import-list">
            <input type="search" value={query} placeholder={t('song.imp.find')} aria-label={t('song.imp.find')} data-testid="song-import-find" onChange={(e) => setQuery(e.target.value)} />
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px]">
              <span data-testid="song-import-count">{t('song.imp.selected', { n: picked.size, t: entries.length })}</span>
              <button className="btn btn-ghost" onClick={pickShown}>{t('song.imp.selectShown', { n: shown.length })}</button>
              <button className="btn btn-ghost" onClick={() => setPicked(new Set())}>{t('song.imp.selectNone')}</button>
            </div>
            {picked.size >= MAX_PICK && <p className="my-1 text-[13px] text-warn">{t('song.imp.limit', { n: MAX_PICK })}</p>}
            <ul className="m-0 max-h-56 list-none overflow-auto p-0 text-[13px]">
              {shown.slice(0, 200).map((e) => (
                <li key={e.path}><label className="flex items-start gap-2 py-1"><input type="checkbox" style={{ width: 'auto', marginTop: 3 }} checked={picked.has(e.path)} onChange={() => toggle(e.path)} />
                  <span className="min-w-0">{e.name.replace(/\.[a-z0-9]+$/i, '')}
                    {previews.get(e.path)?.likely === false && <span className="ml-2 text-warn">{t('song.imp.notSong')}</span>}
                    <span className="block truncate text-muted">{previews.get(e.path)?.text}</span></span></label></li>
              ))}
              {shown.length > 200 && <li className="py-1 text-muted">{t('song.imp.more', { n: shown.length - 200 })}</li>}
            </ul>
          </div>
        )}
        <label className="lbl">{t('song.imp.paste')}</label>
        <input value={pasteTitle} placeholder={t('song.imp.pasteTitle')} data-testid="song-import-paste-title" onChange={(e) => setPasteTitle(e.target.value)} />
        <textarea rows={6} className="mt-2" value={paste} data-testid="song-import-paste" onChange={(e) => setPaste(e.target.value)} />
        <label className="mt-3 flex items-center gap-2 text-[13px]"><input type="checkbox" style={{ width: 'auto' }} checked={keep} onChange={(e) => setKeep(e.target.checked)} />{t('song.imp.keepDups')}</label>
        <div className="mt-3 flex items-center gap-3">
          <button className="btn btn-primary" disabled={busy || total === 0} onClick={run} data-testid="song-import-run">{busy ? `${t('song.imp.running')} ${done}/${total}` : total > 1 ? `${t('song.imp.run')} (${total})` : t('song.imp.run')}</button>
          <button className="btn" onClick={() => onOpenChange(false)}>{t('common.close')}</button>
          {undoIds.length > 0 && <button className="btn btn-ghost ml-auto" disabled={busy} onClick={() => void undo()} data-testid="song-import-undo"><Ic icon={Trash2} /> {t('song.imp.undo', { n: undoIds.length })}</button>}
        </div>
        {notice && <p role="status" className="mb-0 mt-2 text-[13px]" data-testid="song-import-notice">{notice}</p>}
        {localErrors.length > 0 && <p className="text-[13px]" style={{ color: 'var(--color-live)' }}>{localErrors.slice(0, 10).join(', ')}: {t('song.imp.err.unreadable')}</p>}
        {res && (
          <div className="mt-3" data-testid="song-import-report">
            <div className="font-semibold">{t('song.imp.result', { c: res.created, d: res.duplicates, e: res.errors })}</div>
            <ul className="m-0 mt-1 max-h-48 list-none overflow-auto p-0 text-[13px]">
              {res.report.map((r, i) => (
                <li key={i} className="py-0.5" style={{ color: r.status === 'error' ? 'var(--color-live)' : r.status === 'duplicate' ? 'var(--color-muted)' : undefined }}>
                  {r.title ?? r.name} — {r.status === 'created' ? t('song.imp.created') : r.status === 'duplicate' ? t('song.imp.duplicate') : `${t('song.imp.error')}: ${t(`song.imp.err.${r.error ?? 'unreadable'}` as 'song.imp.err.empty')}`}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Modal>
  );
}

// ───────────────────────── Vista da biblioteca de louvores ─────────────────────────
const FILTERS: Filter[] = ['all', 'fav', 'recent', 'used', 'dups'];

export function SongsView() {
  const t = useT();
  const songs = useStore((s) => s.songs);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sel, setSel] = useState<string | 'new' | null>(null);
  const [importing, setImporting] = useState(false);

  const groups = useMemo(() => findDuplicateGroups(songs), [songs]);
  const dupIds = useMemo(() => new Set(groups.flat()), [groups]);
  const hits = useMemo(() => {
    let list = searchSongs(songs, q);
    if (filter === 'fav') list = list.filter((h) => h.song.favorite);
    if (filter === 'recent') list = list.filter((h) => h.song.lastUsedAt).sort((a, b) => (b.song.lastUsedAt ?? '').localeCompare(a.song.lastUsedAt ?? ''));
    if (filter === 'used') list = list.filter((h) => h.song.useCount > 0).sort((a, b) => b.song.useCount - a.song.useCount);
    if (filter === 'dups') list = list.filter((h) => dupIds.has(h.song.id));
    return list;
  }, [songs, q, filter, dupIds]);
  const selected = sel && sel !== 'new' ? songs.find((s) => s.id === sel) ?? null : null;

  // O diálogo de importação fica sempre na mesma posição da árvore: ao importar para uma biblioteca vazia a vista
  // muda de "vazia" para "com lista", e se o diálogo fosse remontado o relatório desaparecia.
  const empty = songs.length === 0 && sel !== 'new';
  return (
    <>
      {empty ? (
        <div className="flex flex-1 items-center justify-center p-6" data-testid="songs-view">
          <EmptyState icon={Music} title={t('song.emptyTitle')} text={t('song.emptyText')}>
            <button className="btn btn-primary" onClick={() => setSel('new')} data-testid="song-new"><Ic icon={Plus} /> {t('song.new')}</button>
            <button className="btn" onClick={() => setImporting(true)} data-testid="song-import"><Ic icon={Upload} /> {t('song.import')}</button>
          </EmptyState>
        </div>
      ) : (
    <div className="flex min-h-0 flex-1" data-testid="songs-view">
      <aside className="flex w-[340px] shrink-0 flex-col border-r border-line">
        <div className="flex items-center gap-2 p-3">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-2.5 top-2.5 text-muted"><Ic icon={Search} size={15} /></span>
            <input value={q} placeholder={t('song.search')} aria-label={t('song.search')} data-testid="song-search" style={{ paddingLeft: 32 }} onChange={(e) => setQ(e.target.value)} />
          </div>
          <button className="btn btn-primary" title={t('song.new')} aria-label={t('song.new')} onClick={() => setSel('new')} data-testid="song-new"><Ic icon={Plus} /></button>
          <button className="btn" title={t('song.import')} aria-label={t('song.import')} onClick={() => setImporting(true)} data-testid="song-import"><Ic icon={Upload} /></button>
        </div>
        <div className="flex flex-wrap gap-1 px-3 pb-2" role="tablist">
          {FILTERS.map((f) => (
            <button key={f} role="tab" aria-selected={filter === f} className="btn" data-testid={`song-filter-${f}`} style={{ padding: '3px 9px', fontSize: 12, borderColor: filter === f ? 'var(--color-brand)' : undefined }} onClick={() => setFilter(f)}>{t(`song.f.${f}` as 'song.f.all')}</button>
          ))}
        </div>
        <div className="px-3 pb-1 text-xs text-muted">{filter === 'dups' ? t('song.dupGroups', { n: groups.length }) : t('song.count', { n: hits.length })}</div>
        <ul className="m-0 flex-1 list-none overflow-auto p-2" data-testid="song-list">
          {hits.length === 0 && <li className="p-3 text-[13px] text-muted">{filter === 'dups' ? t('song.dupNone') : t('song.none')}</li>}
          {hits.slice(0, 300).map(({ song, snippet }) => (
            <li key={song.id}>
              <div role="button" tabIndex={0} data-testid="song-row" data-active={sel === song.id} aria-current={sel === song.id}
                className="mb-1 flex cursor-pointer items-center gap-2 rounded-md border bg-panel p-2" style={{ borderColor: sel === song.id ? 'var(--color-brand)' : 'var(--color-line)' }}
                onClick={() => setSel(song.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSel(song.id); } }}>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{song.title}</div>
                  <div className="truncate text-xs text-muted">{snippet ?? ([song.authors, song.useCount > 0 ? t('song.usedTimes', { n: song.useCount }) : t('song.neverUsed')].filter(Boolean).join(' · '))}</div>
                  {dupIds.has(song.id) && <div className="text-xs" style={{ color: '#f5b942' }}>{t('song.dupBadge')}</div>}
                </div>
                <FavoriteStar song={song} size={15} />
              </div>
            </li>
          ))}
        </ul>
      </aside>
      {sel === null
        ? <div className="flex flex-1 items-center justify-center text-muted">{t('song.pick')}</div>
        : <SongEditor key={sel} song={selected} onClose={() => setSel(null)} onSaved={(s) => setSel(s.id)} />}
    </div>
      )}
      <ImportDialog open={importing} onOpenChange={setImporting} />
    </>
  );
}

// ───────────────────────── Escolher um louvor dentro do culto ─────────────────────────
export function SongPicker({ insertInto }: { insertInto: string | null | undefined }) {
  const t = useT();
  const { songs, openService, refresh, notify } = useStore();
  const [q, setQ] = useState('');
  const [arr, setArr] = useState<Record<string, string>>({});
  const hits = useMemo(() => searchSongs(songs, q).slice(0, 40), [songs, q]);
  if (songs.length === 0) return null;
  return (
    <div className="border-b border-line p-2" data-testid="song-picker">
      <input value={q} placeholder={t('song.search')} aria-label={t('song.search')} data-testid="song-picker-search" onChange={(e) => setQ(e.target.value)} />
      <ul className="m-0 mt-2 max-h-72 list-none overflow-auto p-0">
        {hits.map(({ song }) => (
          <li key={song.id} className="mb-1 flex items-center gap-2 rounded-md border border-line bg-panel p-2" data-testid="song-pick-row">
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold"><Ic icon={Music} /> {song.title}</div>
              <div className="truncate text-xs text-muted">{song.authors || t('song.sections', { n: song.sections.length })}</div>
            </div>
            {song.arrangements.length > 0 && (
              <select style={{ width: 130 }} value={arr[song.id] ?? ''} aria-label={t('song.insertArr')} onChange={(e) => setArr((m) => ({ ...m, [song.id]: e.target.value }))}>
                <option value="">{t('song.arrDefault')}</option>
                {song.arrangements.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            )}
            <button className="btn" disabled={!insertInto} data-testid="song-pick-insert" onClick={async () => {
              if (!insertInto) return;
              const r = await api.insertSong(song.id, { serviceId: insertInto, arrangementId: arr[song.id] || null }).catch(() => null);
              if (!r) return;
              await Promise.all([openService(insertInto), refresh('songs')]);
              notify(t('song.inserted', { n: r.slides.length }));
            }}>{t('lib.insert')}</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
