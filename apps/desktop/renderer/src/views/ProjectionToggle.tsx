import { useEffect, useState } from 'react';
import { useT } from '../store';

/** Botão sempre visível na barra lateral: projetar e fechar a projeção com um clique (ou ⌥⌘P / Ctrl+Alt+P em qualquer janela). */
export function ProjectionToggle() {
  const t = useT();
  const bridge = window.beamly;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!bridge) return;
    const load = () => void bridge.outputs.list().then((o) => setOpen(o.some((x) => x.open)));
    load();
    return bridge.outputs.onChange(load);
  }, [bridge]);
  if (!bridge) return null;
  const key = bridge.platform === 'darwin' ? '⌥⌘P' : 'Ctrl+Alt+P';
  return (
    <button
      className={`btn w-full justify-center text-xs ${open ? 'btn-live' : ''}`} data-testid="projection-toggle" data-open={open}
      title={t('proj.hint').replace('{key}', key)} onClick={() => void bridge.outputs.toggle()}
    >
      {open ? `⏹ ${t('proj.close')}` : `▶ ${t('proj.open')}`} <span className="kbd" style={{ color: 'inherit', opacity: 0.8 }}>{key}</span>
    </button>
  );
}
