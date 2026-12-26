import { useEffect, useState } from 'react';
import { Ban } from 'lucide-react';
import { activationApi } from '../api';
import logo from '../assets/beamly-logo.svg';
import { useStore, useT } from '../store';
import { Ic } from '../ui';
import { Update } from './Update';

/** Instalação bloqueada no painel: nada da app fica acessível. Desaparece sozinho quando for desbloqueada. */
export function Blocked() {
  const t = useT();
  const toast = useStore((s) => s.toast);
  const notify = useStore((s) => s.notify);
  const refresh = useStore((s) => s.refresh);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void window.beamly?.outputs.stop(); void window.beamly?.stage.close(); }, []);
  const recheck = async () => {
    setBusy(true);
    try { await activationApi.check(); await refresh('activation'); } catch { notify(t('act.offline')); }
    setBusy(false);
  };
  return (
    <div className="flex h-full flex-col" data-testid="blocked-screen">
      <div className="titlebar-drag" />
      <Update />
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-8 text-center" role="alert">
        <img src={logo} alt="Beamly" className="h-8" />
        <h1 className="flex items-center gap-2 text-xl font-semibold"><Ic icon={Ban} />{t('block.title')}</h1>
        <p className="max-w-md text-muted">{t('block.bar')}</p>
        <button className="btn btn-primary" data-testid="blocked-check" disabled={busy} onClick={() => void recheck()}>{t('act.check')}</button>
      </div>
      {toast && <div className="fixed bottom-4 left-1/2 -translate-x-1/2 rounded-md border border-line bg-panel-2 px-4 py-2 shadow-lg">{toast}</div>}
    </div>
  );
}
