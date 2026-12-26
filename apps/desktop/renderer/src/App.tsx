import { useEffect } from 'react';
import { actionForKey, isTypingTarget, type ShortcutAction } from '@beamly/ui';
import { useBible, useStore } from './store';
import { upNext } from './advance';
import { BibleView } from './views/BibleView';
import { DevicesView } from './views/Devices';
import { LibraryView } from './views/LibraryView';
import { MediaView } from './views/Media';
import { ServicesView } from './views/Services';
import { QuickFind } from './views/QuickFind';
import { ExtraBar, QuickBible } from './views/QuickBible';
import { Sidebar } from './views/Sidebar';
import { ProfileView } from './views/Profile';
import { SettingsView } from './views/Settings';
import { Activation } from './views/Activation';
import { Help } from './views/Help';
import { TopBar } from './views/TopBar';
import { Update } from './views/Update';
import { Blocked } from './views/Blocked';
import { Tour } from './views/Tour';
import { TelemetryPrompt } from './views/Telemetry';

function runShortcut(action: string) {
  const s = useStore.getState();
  if (s.activation?.blocked || s.view !== 'services' || !s.serviceId) return;
  const idx = s.slides.findIndex((x) => x.id === s.live?.preview?.slideId);
  switch (action as ShortcutAction) {
    case 'next': return s.send({ type: s.mode === 'volunteer' && upNext(s.slides, s.live).chosen ? 'live.take' : 'live.next' });
    case 'prev': return s.send({ type: 'live.prev' });
    case 'take': return s.send({ type: 'live.take' });
    case 'blank': return s.send({ type: 'live.blank' });
    case 'selectUp': { const p = s.slides[idx - 1]; if (p) s.send({ type: 'preview.select', slideId: p.id }); return; }
    case 'selectDown': { const n = s.slides[idx + 1]; if (n) s.send({ type: 'preview.select', slideId: n.id }); return; }
  }
}

export function App() {
  const { view, toast, init } = useStore();
  useEffect(() => {
    // Esconde o preloader quando os dados iniciais chegaram (ou, no máximo, ao fim de 6 s: nunca esconder uma app que funciona).
    const hide = () => { const b = document.getElementById('boot'); if (!b) return; b.classList.add('boot-done'); setTimeout(() => b.remove(), 250); };
    const cap = setTimeout(hide, 6000);
    void init().finally(() => { clearTimeout(cap); hide(); });
    return () => clearTimeout(cap);
  }, [init]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (useStore.getState().activation?.blocked || isTypingTarget(e.target) || document.querySelector('[role="dialog"]')) return;
      // Esc com um extra (versículo avulso) no ar: volta ao culto.
      if (e.key === 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey && useStore.getState().live?.overlay) { e.preventDefault(); useStore.getState().send({ type: 'overlay.clear' }); return; }
      const a = actionForKey(e, useStore.getState().bindings);
      if (a) { e.preventDefault(); runShortcut(a); }
    };
    // Ctrl/⌘+K abre/fecha o Quick Find (também a partir de um campo de texto).
    const onFind = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== useStore.getState().bindings.combos.quickFind) return;
      e.preventDefault();
      if (useStore.getState().mode === 'volunteer') return; // o Modo Voluntário não tem pesquisa global
      const st = useStore.getState();
      if (st.quickFind) st.setQuickFind(false);
      else if (!document.querySelector('[role="dialog"]')) st.setQuickFind(true);
    };
    // Ctrl/⌘+B abre/fecha a Bíblia rápida (também a partir de um campo de texto).
    const onBible = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== useStore.getState().bindings.combos.quickBible) return;
      e.preventDefault();
      const st = useStore.getState();
      if (st.brand && !st.brand.bible) return;
      if (st.quickBible) st.setQuickBible(false);
      else if (!document.querySelector('[role="dialog"]')) st.setQuickBible(true);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keydown', onFind);
    window.addEventListener('keydown', onBible);
    // Teclas carregadas na janela de projeção chegam em bruto; a ação é a dos atalhos do utilizador.
    const off = window.beamly?.onShortcut((key) => { const a = actionForKey({ key }, useStore.getState().bindings); if (a) runShortcut(a); });
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keydown', onFind); window.removeEventListener('keydown', onBible); off?.(); };
  }, []);

  const bible = useBible();
  const blocked = useStore((s) => s.activation?.blocked);
  if (blocked) return <Blocked />;
  return (
    <div className="flex h-full">
      <Sidebar />
      <main className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <Activation />
        <Update />
        <ExtraBar />
        <div className="flex min-h-0 min-w-0 flex-1">
        {view === 'services' && <ServicesView />}
        {view === 'library' && <LibraryView />}
        {view === 'bible' && bible && <BibleView />}
        {view === 'media' && <MediaView />}
        {view === 'devices' && <DevicesView />}
        {view === 'profile' && <ProfileView />}
        {view === 'settings' && <SettingsView />}
        </div>
      </main>
      <QuickFind />
      <Help />
      <Tour />
      <TelemetryPrompt />
      {bible && <QuickBible />}
      {toast && <div className="fixed bottom-4 left-1/2 -translate-x-1/2 rounded-md border border-line bg-panel-2 px-4 py-2 shadow-lg">{toast}</div>}
    </div>
  );
}
