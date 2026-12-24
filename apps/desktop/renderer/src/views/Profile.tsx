import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Lock, Trash2 } from 'lucide-react';
import type { Profile } from '@beamly/protocol';
import { api, mediaUrl } from '../api';
import { useSafe, useStore, useT } from '../store';
import { Ic, Page } from '../ui';
import { AudienceCards } from './Audience';
import { useUpload } from './Background';

const EMPTY: Profile = { kind: 'church', showBible: false, name: '', city: '', responsible: '', email: '', phone: '', logo: null, logoOnSlides: false };
const FIELDS = ['name', 'city', 'responsible', 'email', 'phone'] as const;

/** Perfil da igreja: logótipo e contactos. Tudo fica neste computador; só o nome e o logótipo aparecem no projetor. */
export function ProfileView() {
  const t = useT();
  const safe = useSafe();
  const notify = useStore((s) => s.notify);
  const upload = useUpload();
  const file = useRef<HTMLInputElement>(null);
  const [p, setP] = useState<Profile | null>(null);

  useEffect(() => { void api.getSetting<Profile>('profile').then((r) => setP({ ...EMPTY, ...(r.value ?? {}) })).catch(() => setP(EMPTY)); }, []);
  if (!p) return <Page title={t('nav.profile')} testId="profile-view"><span /></Page>;

  const save = async (next: Profile) => {
    setP(next);
    try { await api.setSetting('profile', next); notify(t('profile.saved')); }
    catch { notify(t(safe.active ? 'safe.blocked' : 'save.failed')); }
  };
  const addLogo = async (files: File[]) => {
    const m = await upload(files.filter((f) => f.type.startsWith('image/')));
    if (m) await save({ ...p, logo: m.hash });
  };

  return (
    <Page title={t('nav.profile')} testId="profile-view">
      {safe.active && <div className="mb-2 text-xs text-warn"><Ic icon={Lock} /> {t('safe.settingsLocked')}</div>}
      <div className="page-grid">
        <section className="page-card page-span">
          <label className="lbl mt-0">{t('aud.title')}</label>
          <AudienceCards value={p.kind} onPick={(kind) => void save({ ...p, kind })} />
          {p.kind === 'event' && (
            <label className="mt-3 flex items-center gap-2 text-sm">
              <input type="checkbox" style={{ width: 'auto' }} disabled={safe.active} checked={p.showBible} data-testid="profile-show-bible" onChange={(e) => void save({ ...p, showBible: e.target.checked })} />
              {t('aud.showBible')}
            </label>
          )}
        </section>
        <section className="page-card">
          <label className="lbl mt-0">{t('profile.logo')}</label>
          <div className="profile-logo">{p.logo ? <img src={mediaUrl(p.logo)} alt={p.name} data-testid="profile-logo" /> : <span className="text-muted">{t('profile.noLogo')}</span>}</div>
          <div className="mt-2 flex gap-2">
            <button type="button" className="btn btn-primary" disabled={safe.active} onClick={() => file.current?.click()}><Ic icon={ImagePlus} /> {t(p.logo ? 'profile.changeLogo' : 'profile.addLogo')}</button>
            {p.logo && <button type="button" className="btn" disabled={safe.active} onClick={() => void save({ ...p, logo: null })}><Ic icon={Trash2} /> {t('profile.removeLogo')}</button>}
          </div>
          <input ref={file} type="file" hidden accept="image/png,image/jpeg,image/webp" data-testid="profile-file" onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; void addLogo(f); }} />
          <div className="mt-2 text-xs text-muted">{t('profile.logoHint')}</div>
          <label className="mt-3 flex items-center gap-2 text-sm">
            <input type="checkbox" style={{ width: 'auto' }} disabled={safe.active || !p.logo} checked={p.logoOnSlides} data-testid="profile-on-slides" onChange={(e) => void save({ ...p, logoOnSlides: e.target.checked })} />
            {t('profile.onSlides')}
          </label>
        </section>
        <form className="page-card" onSubmit={(e) => { e.preventDefault(); void save(p); }}>
          {FIELDS.map((f, i) => (
            <div key={f}>
              <label className={`lbl ${i === 0 ? 'mt-0' : ''}`} htmlFor={`profile-${f}`}>{t(`profile.${f}`)}</label>
              <input id={`profile-${f}`} data-testid={`profile-${f}`} type={f === 'email' ? 'email' : f === 'phone' ? 'tel' : 'text'} disabled={safe.active} maxLength={f === 'phone' ? 40 : 120} value={p[f]} onChange={(e) => setP({ ...p, [f]: e.target.value })} />
            </div>
          ))}
          <button type="submit" className="btn btn-primary mt-3" disabled={safe.active} data-testid="profile-save">{t('profile.save')}</button>
          <div className="mt-2 text-xs text-muted">{t('profile.privacy')}</div>
        </form>
      </div>
    </Page>
  );
}
