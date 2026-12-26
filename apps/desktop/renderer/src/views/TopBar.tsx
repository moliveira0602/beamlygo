import { useNow } from '@beamly/ui';
import { CircleHelp } from 'lucide-react';
import { useStore, useT } from '../store';
import { Ic } from '../ui';

/** Hora do computador, no formato do idioma da app. */
function Clock() {
  const locale = useStore((s) => s.locale);
  const now = new Date(useNow(1000));
  return (
    <time dateTime={now.toISOString()} title={now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} data-testid="clock">
      {now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
    </time>
  );
}

/** Faixa fina no topo, igual em todas as abas. No macOS também serve para arrastar a janela. */
export function TopBar() {
  const t = useT();
  const setHelpOpen = useStore((s) => s.setHelpOpen);
  return (
    <div className="topbar" data-mac={window.beamly?.platform === 'darwin'}>
      <button type="button" data-testid="help-open" aria-label={t('help.open')} title={t('help.open')} onClick={() => setHelpOpen(true)}><Ic icon={CircleHelp} size={18} /></button>
      <Clock />
    </div>
  );
}
