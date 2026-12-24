import { Building2, Church } from 'lucide-react';
import { Profile } from '@beamly/protocol';
import { api } from '../api';
import { useSafe, useStore, useT } from '../store';
import { Ic } from '../ui';

/** Igreja ou evento/organização. Sem `onPick`, guarda logo no perfil (primeiros passos). */
export function AudienceCards({ value, onPick }: { value?: 'church' | 'event'; onPick?: (kind: 'church' | 'event') => void }) {
  const t = useT();
  const safe = useSafe();
  const notify = useStore((s) => s.notify);
  const current = useStore((s) => s.brand?.kind) ?? 'church';
  const selected = value ?? current;
  const save = async (kind: 'church' | 'event') => {
    try {
      const r = await api.getSetting<Profile>('profile');
      await api.setSetting('profile', { ...Profile.parse(r.value ?? {}), kind });
    } catch { notify(t('save.failed')); }
  };
  const opts = [{ id: 'church' as const, icon: Church }, { id: 'event' as const, icon: Building2 }];
  return (
    <div className="mode-cards" role="radiogroup" aria-label={t('aud.title')}>
      {opts.map(({ id, icon }) => (
        <button key={id} type="button" role="radio" aria-checked={selected === id} disabled={safe.active} data-testid={`aud-${id}`} className="mode-card" onClick={() => (onPick ? onPick(id) : void save(id))}>
          <span className="mode-card-title"><Ic icon={icon} /> {t(`aud.${id}`)}</span>
          <span className="mode-card-text">{t(`aud.${id}.text`)}</span>
        </button>
      ))}
    </div>
  );
}
