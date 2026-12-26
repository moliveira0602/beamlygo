import { useEffect, useState } from 'react';
import { useStore, useT } from '../store';
import { Modal } from '../ui';

const EVERY = 6 * 60 * 60_000;

/**
 * Janela ao centro quando há uma versão nova. Nada é descarregado sem carregar no botão.
 * Nunca aparece com conteúdo no ecrã (taparia os comandos a meio de um culto), nem por cima do pedido de ativação ou da visita.
 */
export function Update() {
  const t = useT();
  const onAir = useStore((s) => !!(s.live?.live || s.live?.overlay));
  const otherOpen = useStore((s) => s.activationOpen || s.tourOpen);
  const [update, setUpdate] = useState<{ version: string; canInstall: boolean } | null>(null);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<'upd.onAir' | 'upd.failed' | null>(null);

  useEffect(() => {
    const ask = () => void window.beamly?.update.check().then(setUpdate);
    ask();
    const timer = setInterval(ask, EVERY);
    return () => clearInterval(timer);
  }, []);

  if (!update) return null;
  const install = async () => {
    setBusy(true); setProblem(null);
    const result = await window.beamly!.update.install();
    if (result === 'on_air') setProblem('upd.onAir');
    if (result === 'failed') setProblem('upd.failed');
    if (result === 'opened') setHidden(true);
    if (result !== 'ok') setBusy(false); // com 'ok' a app fecha-se para instalar
  };
  // enquanto descarrega, a janela não se fecha
  return (
    <Modal open={!hidden && !otherOpen && (busy || !onAir)} onOpenChange={(open) => { if (!open && !busy) setHidden(true); }} title={t('upd.title')} sticky width={440}>
      <div data-testid="update-popup">
        <p className="text-sm text-muted" role="status">{t(busy && update.canInstall ? 'upd.downloading' : update.canInstall ? 'upd.available' : 'upd.manual', { v: update.version })}</p>
        {problem && <p className="mt-2 text-sm text-warn" role="alert">{t(problem)}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn" disabled={busy} onClick={() => setHidden(true)}>{t('upd.later')}</button>
          <button className="btn btn-primary" disabled={busy} data-testid="update-now" onClick={() => void install()}>{t(update.canInstall ? 'upd.now' : 'upd.get')}</button>
        </div>
      </div>
    </Modal>
  );
}
