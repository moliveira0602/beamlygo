import { searchDocs, type SearchDoc } from '@beamly/core';
import type { SearchResult } from '@beamly/protocol';
import type { MessageKey } from '@beamly/i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { useBible, useStore, useT, type View } from '../store';
import { Modal } from '../ui';
import { biblePreferred } from './BibleView';

type Kind = SearchResult['kind'] | 'action' | 'view';
interface Row { key: string; kind: Kind; title: string; sub: string | null; score: number; run(): Promise<void> | void }

const VIEWS: Array<{ id: View; key: 'nav.services' | 'nav.library' | 'nav.bible' | 'nav.media' | 'nav.devices' | 'nav.settings' }> = [
  { id: 'services', key: 'nav.services' }, { id: 'library', key: 'nav.library' }, { id: 'bible', key: 'nav.bible' }, { id: 'media', key: 'nav.media' }, { id: 'devices', key: 'nav.devices' }, { id: 'settings', key: 'nav.settings' },
];

/** Pesquisa universal (Ctrl/⌘+K). Tudo local; Enter prepara no Preview e nunca coloca nada no ar. */
export function QuickFind() {
  const t = useT();
  const st = useStore();
  const bible = useBible();
  const { quickFind: open, setQuickFind } = st;
  const [q, setQ] = useState('');
  const [found, setFound] = useState<SearchResult[]>([]);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const seq = useRef(0);

  // Ações e vistas (cliente): pesquisáveis com a mesma função pura do servidor.
  const local = useMemo(() => {
    const docs: Array<SearchDoc & { run(): void | Promise<void> }> = [
      { id: 'act:next', kind: 'action', title: t('live.next'), run: () => st.send({ type: 'live.next' }) },
      { id: 'act:prev', kind: 'action', title: t('live.prev'), run: () => st.send({ type: 'live.prev' }) },
      { id: 'act:take', kind: 'action', title: t('live.take'), run: () => st.send({ type: 'live.take' }) },
      { id: 'act:blank', kind: 'action', title: t('live.blank'), run: () => st.send({ type: 'live.blank' }) },
      { id: 'act:stop', kind: 'action', title: t('live.stop'), run: () => st.send({ type: 'live.stop' }) },
      { id: 'act:safe', kind: 'action', title: t('safe.off'), run: async () => { await api.setSafe(!st.safeManual); await st.refresh('safe'); } },
      ...VIEWS.filter((v) => bible || v.id !== 'bible').map((v) => ({ id: `view:${v.id}`, kind: 'view' as const, title: t(v.key), run: () => st.setView(v.id) })),
    ];
    return docs;
  }, [t, st.safeManual, st.send]);

  useEffect(() => { if (open) { setQ(''); setFound([]); setActive(0); } }, [open]);

  // Debounce curto; descarta respostas atrasadas (seq).
  useEffect(() => {
    if (!open) return;
    const mine = ++seq.current;
    if (!q.trim()) { setFound([]); return; }
    const id = setTimeout(() => { void api.search(q, 20, biblePreferred(), st.locale).then((r) => { if (mine === seq.current) setFound(r); }).catch(() => { if (mine === seq.current) setFound([]); }); }, 60);
    return () => clearTimeout(id);
  }, [q, open]);

  const close = useCallback(() => setQuickFind(false), [setQuickFind]);

  const openSlide = async (r: SearchResult) => {
    const live = useStore.getState().live;
    st.setView('services');
    await st.openService(r.serviceId!);
    if (live?.live && live.serviceId !== r.serviceId) { st.notify(t('qf.otherLive')); return; }
    st.send({ type: 'preview.select', slideId: r.slideId! });
  };
  const insertLibrary = async (r: SearchResult) => {
    const { serviceId, library } = useStore.getState();
    const item = library.find((l) => l.id === r.libraryId);
    if (!item) return;
    if (!serviceId) { st.notify(t('qf.noService')); return; }
    const added = await st.guarded(() => api.addSlides(serviceId, item.contents));
    if (!added) return;
    st.setView('services');
    await st.openService(serviceId);
    const slides = useStore.getState().slides;
    const first = slides[slides.length - item.contents.length];
    if (first) st.send({ type: 'preview.select', slideId: first.id });
    st.notify(t('qf.added'));
  };

  /** Louvor achado: acrescenta o arranjo natural ao culto aberto e deixa o primeiro slide em Preview. */
  const insertSong = async (r: SearchResult) => {
    const { serviceId } = useStore.getState();
    if (!serviceId) { st.notify(t('qf.noService')); return; }
    const res = await api.insertSong(r.songId!, { serviceId }).catch(() => null);
    if (!res) return;
    st.setView('services');
    await st.openService(serviceId);
    if (res.slides[0]) st.send({ type: 'preview.select', slideId: res.slides[0].id });
    st.notify(t('song.inserted', { n: res.slides.length }));
  };

  /** Versículo pedido de improviso: cria os slides no culto aberto e deixa o primeiro em Preview (nunca no ar). */
  const insertBible = async (r: SearchResult) => {
    const { serviceId } = useStore.getState();
    if (!serviceId) { st.notify(t('qf.noService')); return; }
    const res = await api.bibleToSlides({ serviceId, ref: r.bibleRef!, translations: [r.translationId!], locale: st.locale }).catch(() => null);
    if (!res) { st.notify(t('bible.badRef')); return; }
    st.setView('services');
    await st.openService(serviceId);
    if (res.slides[0]) st.send({ type: 'preview.select', slideId: res.slides[0].id });
    st.notify(t('bible.added', { n: res.slides.length }));
  };

  const rows: Row[] = useMemo(() => {
    const fromServer: Row[] = found.filter((r) => bible || r.kind !== 'bible').map((r) => ({
      key: r.id, kind: r.kind, title: r.title || '—', sub: r.snippet ?? r.context, score: r.score,
      run: () => (r.kind === 'service' ? (st.setView('services'), st.openService(r.serviceId!)) : r.kind === 'slide' ? openSlide(r) : r.kind === 'media' ? st.setView('media') : r.kind === 'bible' ? insertBible(r) : r.songId ? insertSong(r) : insertLibrary(r)),
    }));
    const fromLocal: Row[] = q.trim()
      ? searchDocs(local, q, 8).map((h) => ({ key: h.doc.id, kind: h.doc.kind as Kind, title: h.doc.title, sub: null, score: h.score, run: h.doc.run }))
      : local.map((d) => ({ key: d.id, kind: d.kind as Kind, title: d.title, sub: null, score: 0, run: d.run }));
    return [...fromServer, ...fromLocal].sort((a, b) => b.score - a.score).slice(0, 12);
  }, [found, local, q]);

  useEffect(() => { setActive(0); }, [q, found.length]);
  useEffect(() => { listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' }); }, [active]);

  const run = async (row: Row | undefined) => { if (!row) return; close(); await row.run(); };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(rows.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); void run(rows[active]); }
  };

  return (
    <Modal open={open} onOpenChange={(o) => setQuickFind(o)} title={t('qf.title')} wide>
      <input
        autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKeyDown} placeholder={t('qf.placeholder')}
        role="combobox" aria-expanded aria-controls="qf-list" aria-activedescendant={rows[active] ? `qf-${active}` : undefined} data-testid="qf-input"
      />
      <ul id="qf-list" role="listbox" ref={listRef} className="m-0 mt-2 max-h-[46vh] list-none overflow-auto p-0" data-testid="qf-list">
        {rows.map((r, i) => (
          <li
            key={r.key} id={`qf-${i}`} role="option" aria-selected={i === active} data-kind={r.kind}
            onMouseMove={() => setActive(i)} onClick={() => void run(r)}
            className="flex cursor-pointer items-baseline gap-3 rounded px-2 py-1.5"
            style={{ background: i === active ? 'var(--color-panel-2)' : 'transparent' }}
          >
            <span className="w-20 shrink-0 text-[11px] uppercase tracking-wide text-muted">{t(`qf.kind.${r.kind}` as MessageKey)}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate">{r.title}</span>
              {r.sub && <span className="block truncate text-xs text-muted">{r.sub}</span>}
            </span>
          </li>
        ))}
        {q.trim() && rows.length === 0 && <li className="px-2 py-3 text-muted" data-testid="qf-empty">{t('qf.empty')}</li>}
      </ul>
      {q.trim() && rows.every((r) => r.kind === 'action' || r.kind === 'view') && <p className="mb-0 mt-2 text-xs text-muted">{t('qf.emptyHint')}</p>}
      <p className="mb-0 mt-3 text-xs text-muted">{t('qf.hint')}</p>
    </Modal>
  );
}
