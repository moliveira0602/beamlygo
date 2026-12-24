import { api } from '../api';
import { useSafe, useStore, useT } from '../store';
import { Empty, EmptyState, Ic, Page, TabBar } from '../ui';
import { BookOpen, LibraryBig, Music, Presentation, X } from 'lucide-react';
import { useState } from 'react';
import { SongsView } from './Songs';

/** Lista da biblioteca. Com `insertInto`, permite inserir no culto (mantém o fundo guardado). */
export function LibraryList({ insertInto }: { insertInto?: string | null }) {
  const { library, refresh, openService, guarded } = useStore();
  const safe = useSafe();
  const t = useT();
  if (library.length === 0) return <Empty>{t('lib.empty')}</Empty>;
  return (
    <ul className={insertInto ? 'm-0 list-none overflow-auto p-2' : 'page-grid m-0 list-none p-0'}>
      {library.map((it) => (
        <li key={it.id} className={`flex items-center gap-2 rounded-md border border-line bg-panel p-2${insertInto ? ' mb-1.5' : ''}`}>
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold"><Ic icon={it.kind === 'song' ? Music : BookOpen} /> {it.title}</div>
            <div className="text-xs text-muted">{t('lib.items', { n: it.contents.length })}</div>
          </div>
          {insertInto && (
            <button className="btn" onClick={async () => { await api.addSlides(insertInto, it.contents); await openService(insertInto); }}>{t('lib.insert')}</button>
          )}
          <button className="btn btn-ghost btn-danger" title={safe.active ? t('safe.locked') : t('common.delete')} disabled={safe.active} aria-label={t('common.delete')} onClick={async () => { if (await guarded(() => api.deleteLibrary(it.id))) await refresh('library'); }}><Ic icon={X} /></button>
        </li>
      ))}
    </ul>
  );
}

export function LibraryView() {
  const t = useT();
  const empty = useStore((s) => s.library.length === 0);
  const setView = useStore((s) => s.setView);
  const [tab, setTab] = useState<'songs' | 'other'>('songs');
  return (
    <Page title={t('nav.library')} testId="library-view" flush={tab === 'songs'}
      tabs={<TabBar<'songs' | 'other'> prefix="lib-tab" value={tab} onChange={setTab} tabs={[{ id: 'songs', label: t('song.tab.songs') }, { id: 'other', label: t('song.tab.other') }]} />}>
      {tab === 'songs' ? <SongsView /> : empty
        ? <EmptyState icon={LibraryBig} title={t('lib.emptyTitle')} text={t('lib.emptyText')}><button className="btn btn-primary" onClick={() => setView('services')}><Ic icon={Presentation} /> {t('lib.goServices')}</button></EmptyState>
        : <LibraryList />}
    </Page>
  );
}
