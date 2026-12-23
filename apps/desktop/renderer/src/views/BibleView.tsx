import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { bookName, parseReference, type BibleLocale } from '@beamly/core';
import type { BibleTranslation } from '@beamly/protocol';
import { api, ApiError, type BibleHit, type BibleLookup } from '../api';
import type { BiblePick } from '../bridge';
import { useStore, useT } from '../store';
import { Empty, Modal } from '../ui';

const PRIMARY_KEY = 'beamly.bible.primary';
export const biblePreferred = (): string | null => { try { return localStorage.getItem(PRIMARY_KEY); } catch { return null; } };

function escapeRe(s: string) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
/** Realça as palavras pesquisadas (sem acentos), como texto: nunca HTML. */
function Highlight({ text, q }: { text: string; q: string }) {
  const words = q.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1);
  if (!words.length) return <>{text}</>;
  const plain = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // NFD sem marcas combinantes mantém o mesmo comprimento para texto composto (á → a): posições alinham.
  if (plain.length !== text.length) return <>{text}</>;
  const re = new RegExp(`(${words.map(escapeRe).join('|')})`, 'gi');
  const out: Array<string | { m: string }> = [];
  let last = 0; let m: RegExpExecArray | null;
  while ((m = re.exec(plain))) { if (m.index > last) out.push(text.slice(last, m.index)); out.push({ m: text.slice(m.index, m.index + m[0].length) }); last = m.index + m[0].length; if (m[0].length === 0) re.lastIndex++; }
  if (last < text.length) out.push(text.slice(last));
  return <>{out.map((p, i) => (typeof p === 'string' ? p : <mark key={i} style={{ background: 'transparent', color: 'var(--color-warn)', fontWeight: 700 }}>{p.m}</mark>))}</>;
}

function ImportDialog({ open, onClose, onInstalled }: { open: boolean; onClose(): void; onInstalled(): void }) {
  const t = useT();
  const bridge = window.beamly;
  const [pick, setPick] = useState<Extract<BiblePick, { ok: true }> | null>(null);
  const [form, setForm] = useState({ name: '', abbreviation: '', language: '', license: 'public-domain' as BibleTranslation['license'], licenseNote: '' });
  const [declared, setDeclared] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [exists, setExists] = useState<string | null>(null);

  useEffect(() => { if (open) { setPick(null); setDeclared(false); setError(null); setExists(null); setBusy(false); } }, [open]);

  const choose = async () => {
    setError(null);
    const r = await bridge?.bible.pick();
    if (!r || ('canceled' in r && r.canceled)) return;
    if (!r.ok) { setError(t('bible.imp.err', { code: r.code ?? r.error ?? String(r.status ?? '?') })); return; }
    setPick(r);
    setForm({ name: r.meta.name || r.fileName, abbreviation: r.meta.abbreviation, language: r.meta.language.toLowerCase().slice(0, 12), license: 'public-domain', licenseNote: r.meta.hint });
  };
  const valid = !!pick && declared && form.name.trim() && form.abbreviation.trim() && form.language.trim().length >= 2;
  const install = async (replace: boolean) => {
    if (!pick || !valid) return;
    setBusy(true); setError(null);
    try {
      await api.bibleImport({ token: pick.token, ...form, source: pick.meta.source, declared: true, replace });
      onInstalled(); onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setExists(pick.suggestedId);
      else if (e instanceof ApiError && e.status === 410) setError(t('bible.imp.expired'));
      else if (e instanceof ApiError && e.status === 423) setError(t('safe.locked'));
      else setError(t('bible.imp.err', { code: e instanceof ApiError ? e.code : 'error' }));
    } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onOpenChange={(o) => !o && onClose()} title={t('bible.imp.title')} wide>
      <p className="mt-0 text-[13px] text-muted">{t('bible.imp.formats')}</p>
      <button className="btn" data-testid="bible-pick" onClick={() => void choose()}>{t('bible.imp.pick')}</button>
      {pick && (
        <div className="mt-3" data-testid="bible-import-form">
          <div className="text-[13px] text-muted" data-testid="bible-summary">{pick.fileName} — {t('bible.imp.summary', { n: pick.verseCount, b: pick.books.length, f: pick.format })}</div>
          <label className="lbl">{t('bible.imp.name')}</label>
          <input value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} data-testid="bible-name" />
          <div className="flex gap-3">
            <div className="flex-1"><label className="lbl">{t('bible.imp.abbr')}</label><input value={form.abbreviation} maxLength={16} onChange={(e) => setForm({ ...form, abbreviation: e.target.value })} data-testid="bible-abbr" /></div>
            <div className="flex-1"><label className="lbl">{t('bible.imp.lang')}</label><input value={form.language} maxLength={12} onChange={(e) => setForm({ ...form, language: e.target.value })} data-testid="bible-lang" /></div>
          </div>
          <label className="lbl">{t('bible.imp.license')}</label>
          <select value={form.license} onChange={(e) => setForm({ ...form, license: e.target.value as BibleTranslation['license'] })} data-testid="bible-license">
            {(['public-domain', 'open', 'user-licensed'] as const).map((l) => <option key={l} value={l}>{t(`bible.license.${l}`)}</option>)}
          </select>
          {form.license === 'user-licensed' && <div className="mt-1 text-xs text-muted">{t('bible.licenseLocal')}</div>}
          <label className="lbl">{t('bible.imp.note')}</label>
          <input value={form.licenseNote} maxLength={300} onChange={(e) => setForm({ ...form, licenseNote: e.target.value })} />
          <label className="mt-3 flex items-start gap-2 text-[13px]">
            <input type="checkbox" style={{ width: 'auto', marginTop: 3 }} checked={declared} onChange={(e) => setDeclared(e.target.checked)} data-testid="bible-declare" />
            <span>{t('bible.imp.declare')}</span>
          </label>
        </div>
      )}
      {exists && (
        <div className="mt-3 rounded-md border border-warn p-3 text-[13px]" data-testid="bible-exists">
          {t('bible.imp.exists', { id: exists })}
          <div className="mt-2"><button className="btn btn-live" onClick={() => void install(true)}>{t('bible.imp.replace')}</button></div>
        </div>
      )}
      {error && <div className="mt-3 text-[13px] text-live" role="alert" data-testid="bible-error">{error}</div>}
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn btn-primary" disabled={!valid || busy || !!exists} onClick={() => void install(false)} data-testid="bible-install">{busy ? t('bible.imp.busy') : t('bible.imp.install')}</button>
      </div>
    </Modal>
  );
}

export function BibleView() {
  const t = useT();
  const { locale, serviceId, openService, notify, guarded, moments } = useStore();
  const [translations, setTranslations] = useState<BibleTranslation[]>([]);
  const [primary, setPrimary] = useState<string | null>(biblePreferred());
  const [secondary, setSecondary] = useState<string>('');
  const [q, setQ] = useState('');
  const [lookup, setLookup] = useState<BibleLookup | null>(null);
  const [hits, setHits] = useState<BibleHit[] | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [removing, setRemoving] = useState<BibleTranslation | null>(null);
  const seq = useRef(0);
  const bibleLocale = locale as BibleLocale;

  const load = useCallback(async () => {
    const list = await api.bibleTranslations().catch(() => [] as BibleTranslation[]);
    setTranslations(list);
    setPrimary((p) => (p && list.some((x) => x.id === p) ? p : list.find((x) => x.language.toLowerCase().startsWith(locale.slice(0, 2)))?.id ?? list[0]?.id ?? null));
    setSecondary((s) => (list.some((x) => x.id === s) ? s : ''));
  }, [locale]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (primary) { try { localStorage.setItem(PRIMARY_KEY, primary); } catch { /* ignora */ } } }, [primary]);

  const ids = useMemo(() => (primary ? [primary, ...(secondary && secondary !== primary ? [secondary] : [])] : []), [primary, secondary]);

  // Referência ("jo 3:16") → passagem; senão texto livre → pesquisa de palavras. Respostas atrasadas são descartadas.
  useEffect(() => {
    const mine = ++seq.current;
    const text = q.trim();
    setHint(null);
    if (!text || !primary) { setLookup(null); setHits(null); return; }
    const id = setTimeout(async () => {
      const parsed = parseReference(text);
      try {
        if (parsed.ok) {
          const r = await api.bibleLookup(text, ids, bibleLocale);
          if (mine !== seq.current) return;
          setLookup(r); setHits(null);
          if (r.translations[0]!.verses.length === 0) setHint(t('bible.noVerses'));
        } else if (parsed.reason === 'incomplete') {
          if (mine !== seq.current) return;
          setLookup(null); setHits(null); setHint(t('bible.incomplete', { book: bookName(parsed.book!, bibleLocale) }));
        } else if (parsed.reason === 'ambiguous_book') {
          if (mine !== seq.current) return;
          setLookup(null); setHits(null); setHint(t('bible.ambiguous'));
        } else {
          const r = await api.bibleSearch(text, primary, bibleLocale);
          if (mine !== seq.current) return;
          setLookup(null); setHits(r); if (r.length === 0) setHint(t('bible.noResults'));
        }
      } catch { if (mine === seq.current) { setLookup(null); setHits(null); setHint(t('bible.badRef')); } }
    }, 120);
    return () => clearTimeout(id);
  }, [q, primary, ids, bibleLocale, t]);

  const add = async () => {
    if (!lookup || !serviceId) return;
    try {
      const r = await api.bibleToSlides({ serviceId, ref: q.trim(), translations: ids, locale: bibleLocale, momentId: null });
      await openService(serviceId);
      notify(t('bible.added', { n: r.slides.length }));
    } catch { notify(t('bible.badRef')); }
  };
  void moments;

  const remove = async () => {
    if (!removing) return;
    const ok = await guarded(() => api.bibleRemove(removing.id));
    setRemoving(null);
    if (ok) { await load(); }
  };

  if (translations.length === 0) {
    return (
      <div className="flex-1 overflow-auto p-6">
        <h2 className="mt-0">{t('bible.title')}</h2>
        <div className="max-w-xl rounded-md border border-line bg-panel p-5" data-testid="bible-empty">
          <strong>{t('bible.empty')}</strong>
          <p className="text-[13px] text-muted">{t('bible.emptyWhy')}</p>
          <button className="btn btn-primary" data-testid="bible-import" onClick={() => setImportOpen(true)}>{t('bible.import')}</button>
        </div>
        <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} onInstalled={() => void load()} />
      </div>
    );
  }

  const cols = lookup?.translations ?? [];
  const rows = cols[0]?.verses ?? [];
  const byKey = cols.map((c) => new Map(c.verses.map((v) => [`${v.chapter}:${v.verse}`, v.text])));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-end gap-3 border-b border-line bg-panel px-4 py-3">
        <div className="min-w-[260px] flex-1">
          <label className="lbl" style={{ marginTop: 0 }}>{t('bible.title')}</label>
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('bible.searchPlaceholder')} data-testid="bible-q" />
        </div>
        <div><label className="lbl" style={{ marginTop: 0 }}>{t('bible.translation')}</label>
          <select value={primary ?? ''} onChange={(e) => setPrimary(e.target.value)} data-testid="bible-primary">{translations.map((x) => <option key={x.id} value={x.id}>{x.abbreviation} · {x.name}</option>)}</select></div>
        {translations.length > 1 && (
          <div><label className="lbl" style={{ marginTop: 0 }}>{t('bible.compare')}</label>
            <select value={secondary} onChange={(e) => setSecondary(e.target.value)} data-testid="bible-secondary">
              <option value="">{t('bible.compareNone')}</option>
              {translations.filter((x) => x.id !== primary).map((x) => <option key={x.id} value={x.id}>{x.abbreviation} · {x.name}</option>)}
            </select></div>
        )}
        <button className="btn" data-testid="bible-import" onClick={() => setImportOpen(true)}>{t('bible.import')}</button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-4">
        {hint && <div className="mb-3 text-[13px] text-muted" data-testid="bible-hint">{hint}</div>}
        {lookup && rows.length > 0 && (
          <section data-testid="bible-passage">
            <div className="mb-2 flex items-center gap-3">
              <h3 className="m-0" data-testid="bible-label">{lookup.label}</h3>
              <span className="text-xs text-muted">{cols.map((c) => c.abbreviation).join(' · ')}</span>
              <div className="flex-1" />
              <button className="btn btn-primary" disabled={!serviceId} title={!serviceId ? t('bible.openServiceFirst') : undefined} data-testid="bible-add" onClick={() => void add()}>{t('bible.addToService')}</button>
            </div>
            {!serviceId && <div className="mb-2 text-xs text-muted">{t('bible.openServiceFirst')}</div>}
            <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(0, 1fr))` }}>
              {cols.map((c, ci) => (
                <div key={c.id} className="rounded-md border border-line bg-panel p-3">
                  {cols.length > 1 && <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-brand">{c.abbreviation}</div>}
                  {rows.map((v) => (
                    <p key={`${v.chapter}:${v.verse}`} className="my-1.5 leading-snug" data-testid="bible-verse">
                      <sup className="mr-1 text-muted">{v.verse}</sup>{byKey[ci]!.get(`${v.chapter}:${v.verse}`) ?? '—'}
                    </p>
                  ))}
                </div>
              ))}
            </div>
          </section>
        )}
        {hits && hits.length > 0 && (
          <ul className="m-0 list-none p-0" data-testid="bible-hits">
            {hits.map((h) => (
              <li key={`${h.book}:${h.chapter}:${h.verse}`}>
                <button className="mb-1.5 w-full border-0 bg-transparent p-2 text-left" style={{ borderBottom: '1px solid var(--color-line)' }} onClick={() => setQ(h.label)}>
                  <span className="mr-2 font-semibold text-brand">{h.label}</span><Highlight text={h.text} q={q} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {!q.trim() && <Empty>{t('bible.searchPlaceholder')}</Empty>}

        <h4 className="mb-2 mt-8">{t('bible.manage')}</h4>
        <div className="grid max-w-3xl gap-2">
          {translations.map((x) => (
            <div key={x.id} className="flex items-center gap-3 rounded-md border border-line bg-panel p-3" data-testid="bible-installed">
              <div className="flex-1"><div className="font-semibold">{x.abbreviation} · {x.name}</div>
                <div className="text-xs text-muted">{x.language} · {x.verseCount} · {t(`bible.license.${x.license}`)}{x.licenseNote ? ` — ${x.licenseNote}` : ''}</div>
                {x.license === 'user-licensed' && <div className="text-xs text-muted">{t('bible.licenseLocal')}</div>}</div>
              <button className="btn btn-danger" onClick={() => setRemoving(x)}>{t('bible.remove')}</button>
            </div>
          ))}
        </div>
      </div>

      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} onInstalled={() => void load()} />
      <Modal open={!!removing} onOpenChange={(o) => !o && setRemoving(null)} title={t('bible.remove')}>
        <p className="mt-0 text-muted">{removing?.abbreviation} · {removing?.name}<br />{t('bible.removeConfirm')}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn" onClick={() => setRemoving(null)}>{t('common.cancel')}</button>
          <button className="btn btn-live" data-testid="bible-remove-confirm" onClick={() => void remove()}>{t('bible.remove')}</button>
        </div>
      </Modal>
    </div>
  );
}
