import { MonitorOff, MonitorPlay } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useStore, useT } from '../store';

/** Botão sempre visível na barra lateral: projetar e fechar a projeção com um clique (ou ⌥⌘P / Ctrl+Alt+P em qualquer janela). */
export function ProjectionToggle() {
  const t = useT();
  const combos = useStore((s) => s.bindings.combos);
  const bridge = window.beamly;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!bridge) return;
    const load = () => void bridge.outputs.list().then((o) => setOpen(o.some((x) => x.open)));
    load();
    return bridge.outputs.onChange(load);
  }, [bridge]);
  if (!bridge) return null;
  const letter = combos.projection.toUpperCase();
  const key = bridge.platform === 'darwin' ? `⌥⌘${letter}` : `Ctrl+Alt+${letter}`;
  return (
    <button
      className={`btn side-btn ${open ? 'btn-live' : ''}`} data-testid="projection-toggle" data-open={open}
      title={t('proj.hint').replace('{key}', key)} onClick={() => void bridge.outputs.toggle()}
    >
      {open ? <MonitorOff size={16} strokeWidth={1.75} aria-hidden /> : <MonitorPlay size={16} strokeWidth={1.75} aria-hidden />}
      <span>{open ? t('proj.close') : t('proj.open')}</span><kbd className="kbd" style={{ color: 'inherit', opacity: 0.8 }}>{key}</kbd>
    </button>
  );
}
