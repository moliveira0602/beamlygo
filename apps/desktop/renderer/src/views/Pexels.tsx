import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ExternalLink, Film, Image as ImageIcon, ImagePlus, KeyRound, Loader2, Play } from 'lucide-react';
import { PEXELS_CATEGORIES } from '@beamly/core';
import { api, ApiError, type PexelsKind, type PexelsPhoto } from '../api';
import { useStore, useT } from '../store';
import { Ic } from '../ui';

/** Abre uma página da Pexels no navegador (o processo principal só deixa passar endereços da Pexels). */
export function ExtLink({ url, children, className }: { url: string; children: React.ReactNode; className?: string }) {
  const bridge = typeof window !== 'undefined' ? window.beamly : undefined;
  if (!bridge) return <span className={className}>{children}</span>;
  return <button type="button" className={`link-btn ${className ?? ''}`} onClick={() => void bridge.openExternal(url)}>{children}<ExternalLink size={12} aria-hidden /></button>;
}

const ERROR_KEYS = ['invalid_key', 'rate_limited', 'offline', 'upstream', 'expired', 'too_big'] as const;

/** Sem `onPick` guarda a foto na Multimédia; com `onPick` (janela "Fundo") um clique na foto usa-a logo. */
export function PexelsPanel({ onPick }: { onPick?: (hash: string, mime: string) => void } = {}) {
  const t = useT();
  const { refresh, notify } = useStore();
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [fromEnv, setFromEnv] = useState(false);
  const [editingKey, setEditingKey] = useState(false);
  const [keyText, setKeyText] = useState('');
  const [kind, setKind] = useState<PexelsKind>('photo');
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [category, setCategory] = useState<string>(PEXELS_CATEGORIES[0].id);
  const [photos, setPhotos] = useState<PexelsPhoto[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [hidden, setHidden] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState<number | null>(null);
  const seq = useRef(0);

  const errorText = (code: string | null) => (code ? t(`px.err.${(ERROR_KEYS as readonly string[]).includes(code) ? code : 'generic'}` as 'px.err.generic') : '');
  const codeOf = (e: unknown) => (e instanceof ApiError ? e.code : 'generic');

  useEffect(() => { void api.pexelsStatus().then((s) => { setConfigured(s.configured); setFromEnv(s.fromEnv); }).catch(() => setConfigured(false)); }, []);

  const load = useCallback(async (k: PexelsKind, cat: string, pg: number, append: boolean) => {
    const mine = ++seq.current;
    setLoading(true); setError(null);
    try {
      const r = await api.pexelsSearch(cat, pg, k);
      if (mine !== seq.current) return;
      setPhotos((cur) => (append ? [...cur, ...r.photos.filter((p) => !cur.some((c) => c.id === p.id))] : r.photos));
      setPage(r.page); setHasMore(r.hasMore); setHidden((h) => (append ? h + r.hidden : r.hidden));
    } catch (e) {
      if (mine !== seq.current) return;
      const code = codeOf(e);
      if (code === 'no_key') setConfigured(false);
      else { setError(code); if (code === 'invalid_key') setEditingKey(true); }
    } finally { if (mine === seq.current) setLoading(false); }
  }, []);

  useEffect(() => { if (configured) { setPhotos([]); setSaved(new Set()); setHidden(0); setHasMore(false); void load(kind, category, 1, false); } }, [configured, kind, category, load]);

  const saveKey = async (key: string | null) => {
    try {
      const r = await api.pexelsSetKey(key);
      setConfigured(r.configured); setEditingKey(false); setKeyText(''); setError(null);
      if (key) notify(t('px.keySaved'));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'safe_mode') notify(t('safe.blocked'));
      else if (e instanceof ApiError && e.status === 400) notify(t('px.keyBad'));
      else setError('generic');
    }
  };

  const use = async (p: PexelsPhoto) => {
    if (busy || (!onPick && saved.has(p.id))) return;
    setBusy(p.id); setError(null);
    try {
      const m = await api.pexelsUse(p.id, kind);
      setSaved((s) => new Set(s).add(p.id));
      await refresh('media');
      // Um vídeo demora: se a janela foi fechada entretanto, só fica guardado (não muda fundos às escondidas).
      if (onPick && mounted.current) onPick(m.hash, m.mime); else notify(t('px.savedToast'));
    } catch (e) { setError(codeOf(e)); }
    finally { setBusy(null); }
  };

  if (configured === null) return <div className="p-4 text-muted" data-testid="pexels-panel"><Ic icon={Loader2} /> {t('px.loading')}</div>;

  const keyForm = (
    <div className="page-card" data-testid="pexels-setup">
      <h3 style={{ margin: 0 }}><Ic icon={KeyRound} /> {t('px.setupTitle')}</h3>
      <p className="mb-3 mt-2 text-muted">{t('px.setupText')}</p>
      <ExtLink url="https://www.pexels.com/api/" className="mb-3">{t('px.getKey')}</ExtLink>
      <label className="lbl">{t('px.keyLabel')}</label>
      <div className="flex gap-2">
        <input type="password" autoComplete="off" spellCheck={false} value={keyText} data-testid="pexels-key-input" onChange={(e) => setKeyText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && keyText.trim()) void saveKey(keyText.trim()); }} />
        <button className="btn btn-primary" disabled={!keyText.trim()} data-testid="pexels-key-save" onClick={() => void saveKey(keyText.trim())}>{t('px.keySave')}</button>
        {configured && <button className="btn" onClick={() => { setEditingKey(false); setKeyText(''); }}>{t('common.cancel')}</button>}
      </div>
      {error === 'invalid_key' && <p className="mb-0 mt-2" style={{ color: 'var(--color-live)' }}>{errorText(error)}</p>}
    </div>
  );

  if (!configured) return <div className="p-1" data-testid="pexels-panel">{keyForm}</div>;

  return (
    <div data-testid="pexels-panel">
      <div className="mb-3 flex gap-2">
        {(['photo', 'video'] as const).map((k) => (
          <button key={k} type="button" aria-pressed={kind === k} className={`btn ${kind === k ? 'btn-primary' : ''}`} disabled={busy !== null} data-testid={`pexels-kind-${k}`} onClick={() => setKind(k)}><Ic icon={k === 'photo' ? ImageIcon : Film} /> {t(`px.kind.${k}`)}</button>
        ))}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2" role="tablist">
        {PEXELS_CATEGORIES.map((c) => (
          <button key={c.id} role="tab" aria-selected={category === c.id} className="btn" data-testid={`pexels-chip-${c.id}`} style={{ borderColor: category === c.id ? 'var(--color-brand)' : undefined }} onClick={() => setCategory(c.id)}>{t(`px.cat.${c.id}` as 'px.cat.forest')}</button>
        ))}
      </div>
      {editingKey && <div className="mb-4">{keyForm}</div>}
      {error && error !== 'invalid_key' && <div className="mb-3 rounded-md border p-2" style={{ borderColor: 'var(--color-live)' }} role="alert" data-testid="pexels-error">{errorText(error)}</div>}

      {photos.length === 0 && !loading && !error && <p className="text-muted" data-testid="pexels-empty">{t('px.empty')}</p>}
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${onPick ? 170 : 220}px, 1fr))` }} data-testid="pexels-grid">
        {photos.map((p) => (
          <figure key={`${kind}-${p.id}`} className="m-0 overflow-hidden rounded-md border border-line bg-panel" data-testid="pexels-tile">
            <div className="group relative aspect-video bg-black">
              <img src={`/api/pexels/thumb/${p.id}?kind=${kind}`} alt={p.alt} loading="lazy" className="h-full w-full object-cover" />
              {p.duration !== undefined && <span className="px-badge"><Ic icon={Play} size={11} /> {p.duration} s</span>}
              {onPick ? (
                <button type="button" className="px-pick" disabled={busy !== null} data-testid="pexels-use" aria-label={`${t('px.use')}: ${p.alt}`} onClick={() => void use(p)}>
                  {busy === p.id && <span className="px-busy"><Ic icon={Loader2} size={22} />{kind === 'video' && ` ${t('px.downloading')}`}</span>}
                </button>
              ) : (
                <button className={`btn absolute bottom-2 right-2 ${saved.has(p.id) ? '' : 'btn-primary'}`} disabled={busy === p.id || saved.has(p.id)} data-testid="pexels-use" onClick={() => void use(p)}>
                  {saved.has(p.id) ? <><Ic icon={Check} /> {t('px.saved')}</> : busy === p.id ? <Ic icon={Loader2} /> : <><Ic icon={ImagePlus} /> {t('px.use')}</>}
                </button>
              )}
            </div>
            <figcaption className="truncate p-2 text-xs text-muted"><ExtLink url={p.photographerUrl}>{t(kind === 'video' ? 'px.videoBy' : 'px.photoBy', { name: p.photographer })}</ExtLink></figcaption>
          </figure>
        ))}
      </div>
      <div className="mt-4 flex items-center gap-3">
        {loading && <span className="text-muted"><Ic icon={Loader2} /> {t('px.loading')}</span>}
        {!loading && hasMore && <button className="btn" data-testid="pexels-more" onClick={() => void load(kind, category, page + 1, true)}>{t('px.more')}</button>}
        {hidden > 0 && <span className="text-xs text-muted">{t('px.hidden', { n: hidden })}</span>}
      </div>
      <p className="mb-0 mt-4 text-xs text-muted">{t('px.note')}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-muted">
        <ExtLink url="https://www.pexels.com/">{t('px.powered')}</ExtLink>
        {onPick ? null : fromEnv ? <span>{t('px.keyFromEnv')}</span> : <>
          <button className="link-btn" data-testid="pexels-key-change" onClick={() => setEditingKey((v) => !v)}>{t('px.keyChange')}</button>
          <button className="link-btn" data-testid="pexels-key-remove" onClick={() => void saveKey(null)}>{t('px.keyRemove')}</button>
        </>}
      </div>
    </div>
  );
}
