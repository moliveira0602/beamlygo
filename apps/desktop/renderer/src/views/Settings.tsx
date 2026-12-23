import { LOCALES, type Locale } from '@beamly/i18n';
import { SHORTCUT_KEYS } from '@beamly/ui';
import { useSafe, useStore, useT } from '../store';
import { Lock } from 'lucide-react';
import { Ic } from '../ui';

const NAMES: Record<Locale, string> = { 'pt-PT': 'Português (Portugal)', 'pt-BR': 'Português (Brasil)', en: 'English', es: 'Español' };
const SC_LABEL = { next: 'shortcuts.next', prev: 'shortcuts.prev', take: 'shortcuts.take', blank: 'shortcuts.blank', selectUp: 'shortcuts.up', selectDown: 'shortcuts.down' } as const;

export function SettingsView() {
  const { locale, setLocale, margin, setMargin } = useStore();
  const t = useT();
  const safe = useSafe();
  return (
    <div className="max-w-xl flex-1 overflow-auto p-6">
      <h2 className="mt-0">{t('nav.settings')}</h2>
      <label className="lbl">{t('set.language')}</label>
      {safe.active && <div className="mb-2 text-xs text-warn"><Ic icon={Lock} /> {t('safe.settingsLocked')}</div>}
      <select disabled={safe.active} value={locale} onChange={(e) => void setLocale(e.target.value as Locale)}>{LOCALES.map((l) => <option key={l} value={l}>{NAMES[l]}</option>)}</select>
      <label className="lbl">{t('set.margin')}</label>
      <input type="number" min={0} max={20} value={margin} onChange={(e) => void setMargin(Math.max(0, Math.min(20, Number(e.target.value) || 0)))} />
      <div className="mt-1 text-xs text-muted">{t('set.marginHint')}</div>
      <label className="lbl">{t('set.version')}</label>
      <div>{window.beamly?.version ?? 'web'}</div>
      {window.beamly && (<><label className="lbl">{t('set.data')}</label><div className="break-all text-xs text-muted">{window.beamly.dataDir}</div></>)}
      <h3 className="mt-6">{t('shortcuts.title')}</h3>
      <table className="w-full text-[13px]"><tbody>
        {SHORTCUT_KEYS.map((s) => <tr key={s.action} className="border-b border-line"><td className="py-1.5"><span className="kbd">{s.label}</span></td><td className="py-1.5 text-muted">{t(SC_LABEL[s.action])}</td></tr>)}
        <tr className="border-b border-line"><td className="py-1.5"><span className="kbd">Ctrl/⌘ K</span></td><td className="py-1.5 text-muted">{t('qf.title')}</td></tr>
      </tbody></table>
    </div>
  );
}
