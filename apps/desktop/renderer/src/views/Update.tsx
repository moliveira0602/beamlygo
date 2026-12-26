import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { useStore, useT } from '../store';
import { Ic } from '../ui';

const EVERY = 6 * 60 * 60_000;

/** Faixa no topo quando há uma versão nova. Nada é descarregado sem carregar no botão. */
export function Update() {
  const t = useT();
  const notify = useStore((s) => s.notify);
  const [update, setUpdate] = useState<{ version: string; canInstall: boolean } | null>(null);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const ask = () => void window.beamly?.update.check().then(setUpdate);
    ask();
    const timer = setInterval(ask, EVERY);
    return () => clearInterval(timer);
  }, []);

  if (!update || hidden) return null;
  const install = async () => {
    setBusy(true);
    const result = await window.beamly!.update.install();
    if (result === 'on_air') notify(t('upd.onAir'));
    if (result === 'failed') notify(t('upd.failed'));
    if (result !== 'ok') setBusy(false); // com 'ok' a app fecha-se para instalar
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-panel-2 px-4 py-2 text-sm" role="status" data-testid="update-bar">
      <span className="flex min-w-0 flex-1 items-center gap-2"><Ic icon={Download} /><span>{t(busy && update.canInstall ? 'upd.downloading' : update.canInstall ? 'upd.available' : 'upd.manual', { v: update.version })}</span></span>
      <button className="btn" disabled={busy} onClick={() => setHidden(true)}>{t('upd.later')}</button>
      <button className="btn btn-primary" disabled={busy} data-testid="update-now" onClick={() => void install()}>{t(update.canInstall ? 'upd.now' : 'upd.get')}</button>
    </div>
  );
}
