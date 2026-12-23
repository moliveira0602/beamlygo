import * as Dialog from '@radix-ui/react-dialog';
import { BookOpenText, ChevronDown, ChevronUp, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BibleTranslation, PublicSlide } from '@beamly/protocol';
import { SlideStage } from '@beamly/ui';
import { api, mediaUrl, type BibleShown } from '../api';
import { useStore, useT } from '../store';
import { Ic } from '../ui';
import { biblePreferred } from './BibleView';

const SECOND_KEY = 'beamly.bible.quick2';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* sem armazenamento: só não lembra */ } };

/**
 * Bíblia rápida (extra culto): escreve-se uma referência, vê-se o que vai aparecer e Enter projeta-a POR CIMA do culto,
 * sem entrar no programa. Setas ↑↓ andam de versículo em versículo; "Voltar ao culto" (ou Esc fora do painel) repõe o programa.
 */
export function QuickBible() {
  const open = useStore((s) => s.quickBible);
  const setOpen = useStore((s) => s.setQuickBible);
  const locale = useStore((s) => s.locale);
  const send = useStore((s) => s.send);
  const t = useT();
  const [bibles, setBibles] = useState<BibleTranslation[]>([]);
  const [primary, setPrimary] = useState('');
  const [second, setSecond] = useState('');
  const [q, setQ] = useState('');
  const [preview, setPreview] = useState<BibleShown | null>(null);
  const [onAir, setOnAir] = useState<BibleShown | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const chunk = useRef(0);
  /** posição mais recente no ar e fila de pedidos: carregar em ↓ depressa nunca repete nem salta versículos */
  const cur = useRef<BibleShown | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const seq = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const overlay = useStore((s) => s.live?.overlay ?? null);

  const ids = useMemo(() => [primary, ...(second && second !== primary ? [second] : [])].filter(Boolean), [primary, second]);

  useEffect(() => {
    if (!open) return;
    setMsg(null); setPreview(null); cur.current = null;
    void api.bibleTranslations().then((b) => {
      setBibles(b);
      const pref = biblePreferred();
      setPrimary((cur) => (cur && b.some((x) => x.id === cur) ? cur : pref && b.some((x) => x.id === pref) ? pref : b[0]?.id ?? ''));
      const s2 = read(SECOND_KEY);
      setSecond(s2 && b.some((x) => x.id === s2) ? s2 : '');
    }).catch(() => setBibles([]));
    setTimeout(() => inputRef.current?.select(), 30);
  }, [open]);

  // Pré-visualização enquanto escreve (debounce curto; descarta respostas atrasadas).
  useEffect(() => {
    if (!open || !ids.length) return;
    const mine = ++seq.current;
    // Acabámos de andar para este versículo: é o que está no ar, não é uma referência nova escrita à mão.
    if (cur.current && q === cur.current.label) { setPreview(cur.current); return; }
    cur.current = null; // escreveu outra referência: as setas partem da pré-visualização, não do que ficou no ar
    chunk.current = 0;
    if (!q.trim()) { setPreview(null); setMsg(null); return; }
    const id = setTimeout(() => {
      void api.bibleShow({ ref: q, translations: ids, locale, dryRun: true })
        .then((r) => { if (mine === seq.current) { setPreview(r); setMsg(null); } })
        .catch(() => { if (mine === seq.current) { setPreview(null); setMsg(t('qb.notFound')); } });
    }, 120);
    return () => clearTimeout(id);
  }, [q, ids, open, locale]);

  /** Pedidos em série: cada um espera pelo anterior e parte do que ficou realmente no ar. */
  const enqueue = useCallback(<T,>(job: () => Promise<T>) => {
    const run = queue.current.then(job, job);
    queue.current = run.catch(() => undefined);
    return run;
  }, []);

  const show = useCallback((body: Omit<Parameters<typeof api.bibleShow>[0], 'translations'>) => enqueue(() => showNow(body)), [enqueue, ids, locale, t]);

  const next = (dir: 'next' | 'prev') => {
    if (!(cur.current ?? preview)) return;
    void enqueue(async () => {
      const at = cur.current; // já com o resultado do passo anterior
      const base = at ?? preview;
      if (!base) return;
      // Passagem longa em blocos: primeiro anda pelos blocos; no fim anda para o versículo seguinte/anterior.
      if (at && dir === 'next' && at.index + 1 < at.chunks) { await showNow({ ref: q, chunk: at.index + 1 }); return; }
      if (at && dir === 'prev' && at.index > 0) { await showNow({ ref: q, chunk: at.index - 1 }); return; }
      const edge = dir === 'next' ? base.last : base.first;
      const r = await showNow({ step: { book: base.book, c: edge.c, v: edge.v, dir } });
      if (r) setQ(r.label);
    });
  };
  /** versão sem fila (já estamos dentro dela) */
  async function showNow(body: Omit<Parameters<typeof api.bibleShow>[0], 'translations'>) {
    try {
      const r = await api.bibleShow({ translations: ids, locale, ...body });
      cur.current = r; setOnAir(r); setMsg(null); chunk.current = r.index;
      return r;
    } catch (e) {
      setMsg((e as { code?: string }).code === 'end_of_book' ? t('qb.end') : t('qb.notFound'));
      return null;
    }
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); if (q.trim() && ids.length) void show({ ref: q, chunk: chunk.current }); }
    else if (e.key === 'ArrowDown' || e.key === 'PageDown') { e.preventDefault(); next('next'); }
    else if (e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); next('prev'); }
  };

  const asSlide = (r: BibleShown | null): PublicSlide | null => (r ? { id: `qb-${r.label}-${r.index}`, rev: 1, content: { kind: 'verse', title: r.content.title ?? '', text: r.content.text ?? '', reference: r.content.reference ?? null, groupLabel: null, backgroundMediaId: null, backgroundKind: null, themeId: null } } : null);
  const shown = overlay ? onAir : null;

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog" aria-describedby={undefined} style={{ width: 'min(720px, 94vw)' }} data-testid="quick-bible">
          <Dialog.Title style={{ margin: '0 0 10px', fontSize: 16 }}><Ic icon={BookOpenText} size={18} /> {t('qb.title')}</Dialog.Title>
          {bibles.length === 0 ? (
            <div className="py-4 text-muted">{t('qb.noBible')}</div>
          ) : (
            <>
              <div className="flex gap-2">
                <input ref={inputRef} autoFocus value={q} placeholder={t('qb.placeholder')} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} data-testid="qb-input" style={{ fontSize: 18, padding: '10px 12px' }} />
                <select value={primary} onChange={(e) => { setPrimary(e.target.value); try { localStorage.setItem('beamly.bible.primary', e.target.value); } catch { /* ignora */ } }} style={{ width: 130 }} aria-label={t('qb.title')} data-testid="qb-primary">
                  {bibles.map((b) => <option key={b.id} value={b.id}>{b.abbreviation}</option>)}
                </select>
                <select value={second} onChange={(e) => { setSecond(e.target.value); write(SECOND_KEY, e.target.value); }} style={{ width: 150 }} aria-label={t('qb.second')} title={t('qb.second')} data-testid="qb-second">
                  <option value="">{t('qb.second')}: {t('qb.none')}</option>
                  {bibles.filter((b) => b.id !== primary).map((b) => <option key={b.id} value={b.id}>{b.abbreviation}</option>)}
                </select>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-3">
                <div>
                  <div className="mb-1 text-xs font-bold tracking-wider text-muted">{t('qb.preview')}{preview && preview.chunks > 1 ? ` · ${t('qb.part', { i: preview.index + 1, n: preview.chunks })}` : ''}</div>
                  <SlideStage slide={asSlide(preview)} mediaUrl={mediaUrl} style={{ width: '100%', border: '2px solid var(--color-preview)', borderRadius: 6 }} />
                </div>
                <div>
                  <div className="mb-1 text-xs font-bold tracking-wider" style={{ color: 'var(--color-live)' }}><span className="live-dot" /> {t('qb.onAir')}{shown && shown.chunks > 1 ? ` · ${t('qb.part', { i: shown.index + 1, n: shown.chunks })}` : ''}</div>
                  <SlideStage slide={asSlide(shown)} mediaUrl={mediaUrl} style={{ width: '100%', border: '2px solid var(--color-live)', borderRadius: 6 }} />
                </div>
              </div>
              <div className="mt-2 min-h-[18px] text-xs" style={{ color: msg ? 'var(--color-warn)' : 'var(--color-muted)' }} data-testid="qb-msg">{msg ?? t('qb.hint')}</div>
              <div className="mt-2 flex flex-wrap gap-2">
                <button className="btn btn-live" disabled={!preview} onClick={() => void show({ ref: q, chunk: chunk.current })} data-testid="qb-show">{t('qb.show')} <span className="kbd" style={{ color: '#fff' }}>Enter</span></button>
                <button className="btn" disabled={!(onAir ?? preview)} onClick={() => next('prev')} data-testid="qb-prev"><Ic icon={ChevronUp} /> {t('qb.prev')}</button>
                <button className="btn" disabled={!(onAir ?? preview)} onClick={() => next('next')} data-testid="qb-next"><Ic icon={ChevronDown} /> {t('qb.next')}</button>
                <button className="btn ml-auto" disabled={!overlay} onClick={() => { send({ type: 'overlay.clear' }); cur.current = null; setOnAir(null); }} data-testid="qb-back"><Ic icon={Undo2} /> {t('qb.back')}</button>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Faixa sempre visível enquanto há um extra no ar: lembra que o ecrã NÃO mostra o programa e permite voltar com um clique. */
export function ExtraBar() {
  const overlay = useStore((s) => s.live?.overlay ?? null);
  const send = useStore((s) => s.send);
  const setOpen = useStore((s) => s.setQuickBible);
  const t = useT();
  if (!overlay) return null;
  return (
    <div className="flex items-center gap-3 border-b px-4 py-2 text-sm" role="status" data-testid="extra-bar" style={{ background: '#3a1214', borderColor: 'var(--color-live)', color: '#ffd7d8' }}>
      <strong className="flex items-center gap-2" style={{ color: 'var(--color-live)' }}><span className="live-dot" /> {t('qb.extraBar')}</strong>
      <span className="truncate">{overlay.content.title} <span className="text-muted">— {t('qb.extraHint')}</span></span>
      <button className="btn ml-auto" onClick={() => setOpen(true)}><Ic icon={BookOpenText} /> {t('qb.title')}</button>
      <button className="btn btn-primary" onClick={() => send({ type: 'overlay.clear' })} data-testid="extra-back"><Ic icon={Undo2} /> {t('qb.back')} <span className="kbd" style={{ color: '#fff' }}>Esc</span></button>
    </div>
  );
}
