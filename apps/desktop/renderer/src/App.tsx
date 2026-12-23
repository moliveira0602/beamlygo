import { useEffect } from 'react';
import logo from './assets/beamly-logo.svg';
import { actionForKey, isTypingTarget, type ShortcutAction } from '@beamly/ui';
import { useStore, useT, type View } from './store';
import { BibleView } from './views/BibleView';
import { DevicesView } from './views/Devices';
import { LibraryView } from './views/LibraryView';
import { MediaView } from './views/Media';
import { ServicesView } from './views/Services';
import { QuickFind } from './views/QuickFind';
import { ProjectionToggle } from './views/ProjectionToggle';
import { SafeToggle } from './views/SafeToggle';
import { SettingsView } from './views/Settings';

const NAV: Array<{ id: View; icon: string; key: 'nav.services' | 'nav.library' | 'nav.bible' | 'nav.media' | 'nav.devices' | 'nav.settings' }> = [
  { id: 'services', icon: '▶', key: 'nav.services' },
  { id: 'library', icon: '♫', key: 'nav.library' },
  { id: 'bible', icon: '✝', key: 'nav.bible' },
  { id: 'media', icon: '▣', key: 'nav.media' },
  { id: 'devices', icon: '⌁', key: 'nav.devices' },
  { id: 'settings', icon: '⚙', key: 'nav.settings' },
];

function runShortcut(action: string) {
  const s = useStore.getState();
  if (s.view !== 'services' || !s.serviceId) return;
  const idx = s.slides.findIndex((x) => x.id === s.live?.preview?.slideId);
  switch (action as ShortcutAction) {
    case 'next': return s.send({ type: 'live.next' });
    case 'prev': return s.send({ type: 'live.prev' });
    case 'take': return s.send({ type: 'live.take' });
    case 'blank': return s.send({ type: 'live.blank' });
    case 'selectUp': { const p = s.slides[idx - 1]; if (p) s.send({ type: 'preview.select', slideId: p.id }); return; }
    case 'selectDown': { const n = s.slides[idx + 1]; if (n) s.send({ type: 'preview.select', slideId: n.id }); return; }
  }
}

export function App() {
  const { view, setView, status, toast, init } = useStore();
  const t = useT();
  useEffect(() => {
    // Esconde o preloader quando os dados iniciais chegaram (ou, no máximo, ao fim de 6 s: nunca esconder uma app que funciona).
    const hide = () => { const b = document.getElementById('boot'); if (!b) return; b.classList.add('boot-done'); setTimeout(() => b.remove(), 250); };
    const cap = setTimeout(hide, 6000);
    void init().finally(() => { clearTimeout(cap); hide(); });
    return () => clearTimeout(cap);
  }, [init]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || document.querySelector('[role="dialog"]')) return;
      const a = actionForKey(e);
      if (a) { e.preventDefault(); runShortcut(a); }
    };
    // Ctrl/⌘+K abre/fecha o Quick Find (também a partir de um campo de texto).
    const onFind = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      const st = useStore.getState();
      if (st.quickFind) st.setQuickFind(false);
      else if (!document.querySelector('[role="dialog"]')) st.setQuickFind(true);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keydown', onFind);
    const off = window.beamly?.onShortcut(runShortcut);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keydown', onFind); off?.(); };
  }, []);

  return (
    <div className="flex h-full">
      <nav className="flex w-[170px] shrink-0 flex-col border-r border-line bg-panel">
        {window.beamly?.platform === 'darwin' && <div className="titlebar-drag" aria-hidden />}
        <div className="px-4 pb-4 pt-1"><img src={logo} alt="Beamly" height={26} style={{ height: 26, width: "auto", display: "block" }} /></div>
        {NAV.map((n) => (
          <button key={n.id} onClick={() => setView(n.id)} className="flex items-center gap-2.5 border-0 px-4 py-2.5 text-left"
            style={{ background: view === n.id ? 'var(--color-panel-2)' : 'transparent', borderLeft: `3px solid ${view === n.id ? 'var(--color-brand)' : 'transparent'}`, color: view === n.id ? 'var(--color-ink)' : 'var(--color-muted)' }}>
            <span className="w-4 text-center">{n.icon}</span>{t(n.key)}
          </button>
        ))}
        <div className="mt-auto grid gap-2 px-3 pb-2"><ProjectionToggle /><SafeToggle /></div>
        <div className="flex items-center gap-2 px-4 pb-3 text-xs text-muted">
          <span className="h-2 w-2 rounded-full" style={{ background: status === 'open' ? 'var(--color-preview)' : 'var(--color-live)' }} />
          {status === 'open' ? t('conn.connected') : t('conn.reconnecting')}
        </div>
      </nav>
      <main className="flex min-w-0 flex-1">
        {view === 'services' && <ServicesView />}
        {view === 'library' && <LibraryView />}
        {view === 'bible' && <BibleView />}
        {view === 'media' && <MediaView />}
        {view === 'devices' && <DevicesView />}
        {view === 'settings' && <SettingsView />}
      </main>
      <QuickFind />
      {toast && <div className="fixed bottom-4 left-1/2 -translate-x-1/2 rounded-md border border-line bg-panel-2 px-4 py-2 shadow-lg">{toast}</div>}
    </div>
  );
}
