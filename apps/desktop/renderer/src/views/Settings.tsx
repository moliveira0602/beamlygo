import { LOCALES, type Locale } from '@beamly/i18n';
import { useSafe, useStore, useT } from '../store';
import { Lock } from 'lucide-react';
import { Ic, Page } from '../ui';
import { ShortcutsEditor } from './Shortcuts';
import { TelemetryCard } from './Telemetry';

const NAMES: Record<Locale, string> = { 'pt-PT': 'Português (Portugal)', 'pt-BR': 'Português (Brasil)', en: 'English', es: 'Español' };

export function SettingsView() {
  const { locale, setLocale, margin, setMargin } = useStore();
  const t = useT();
  const safe = useSafe();
  return (
    <Page title={t('nav.settings')} testId="settings-view">
      <div className="page-grid">
      <section className="page-card">
      <label className="lbl mt-0">{t('set.language')}</label>
      {safe.active && <div className="mb-2 text-xs text-warn"><Ic icon={Lock} /> {t('safe.settingsLocked')}</div>}
      <select disabled={safe.active} value={locale} onChange={(e) => void setLocale(e.target.value as Locale)}>{LOCALES.map((l) => <option key={l} value={l}>{NAMES[l]}</option>)}</select>
      <label className="lbl">{t('set.margin')}</label>
      <input type="number" min={0} max={20} value={margin} onChange={(e) => void setMargin(Math.max(0, Math.min(20, Number(e.target.value) || 0)))} />
      <div className="mt-1 text-xs text-muted">{t('set.marginHint')}</div>
      </section>
      <section className="page-card">
      <label className="lbl mt-0">{t('set.version')}</label>
      <div>{window.beamly?.version ?? 'web'}</div>
      {window.beamly && (<><label className="lbl">{t('set.data')}</label><div className="break-all text-xs text-muted">{window.beamly.dataDir}</div></>)}
      </section>
      <TelemetryCard />
      <section className="page-card page-span">
        <ShortcutsEditor />
      </section>
      </div>
    </Page>
  );
}
