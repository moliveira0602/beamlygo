import { useState } from 'react';
import { api, ApiError } from '../api';
import { useSafe, useStore, useT } from '../store';
import { Empty, Ic, Modal } from '../ui';
import { Production } from './Production';
import { GettingStarted } from './Onboarding';
import { VolunteerView } from './VolunteerView';
import { ImportProgram } from './ImportProgram';
import { Copy, FileUp, Pencil, Plus, Trash2 } from 'lucide-react';

type Dlg = { kind: 'new' } | { kind: 'rename'; id: string; name: string } | { kind: 'dup'; id: string; name: string } | { kind: 'delete'; id: string; name: string } | null;

export function ServicesView() {
  const { services, serviceId, openService, refresh, notify, live, slides } = useStore();
  const volunteer = useStore((s) => s.mode) === 'volunteer';
  const safe = useSafe();
  const t = useT();
  const [dlg, setDlg] = useState<Dlg>(null);
  const [name, setName] = useState('');
  const [importing, setImporting] = useState(false);

  const open = (d: Dlg, initial = '') => { setName(initial); setDlg(d); };
  const submit = async () => {
    if (!dlg) return;
    try {
      if (dlg.kind === 'new') { const s = await api.createService(name); await refresh('services'); await openService(s.id); }
      if (dlg.kind === 'rename') { await api.renameService(dlg.id, name); await refresh('services'); }
      if (dlg.kind === 'dup') { const s = await api.duplicateService(dlg.id, name); await refresh('services'); await openService(s.id); }
      if (dlg.kind === 'delete') {
        await api.deleteService(dlg.id);
        if (serviceId === dlg.id) useStore.setState({ serviceId: null, slides: [], moments: [] });
        await refresh('services');
      }
      setDlg(null);
    } catch (e) {
      notify(e instanceof ApiError && e.code === 'safe_mode' ? t('safe.blocked') : e instanceof ApiError && e.code === 'service_is_live' ? t('svc.isLive') : String(e));
      setDlg(null);
    }
  };

  // Primeira utilização: o guia ocupa a largura toda; a lista de cultos (vazia) só voltaria a ser ruído.
  const firstRun = services.length === 0 && !volunteer && !serviceId;
  return (
    <div className="flex min-w-0 flex-1">
      {!firstRun && !(volunteer && serviceId) && <div className="svc-col flex shrink-0 flex-col border-r border-line bg-panel">
        {!volunteer && <div className="flex flex-col gap-2 p-3">
          <button className="btn btn-primary w-full justify-center" onClick={() => open({ kind: 'new' })} data-testid="svc-new"><Ic icon={Plus} /> {t('svc.new')}</button>
          <button className="btn w-full justify-center" onClick={() => setImporting(true)} data-testid="svc-import"><Ic icon={FileUp} /> {t('prog.open')}</button>
        </div>}
        {services.length === 0 ? <Empty>{t('svc.empty')}</Empty> : (
          <ul className="m-0 min-h-0 flex-1 list-none overflow-auto px-2 pb-2">
            {services.map((s) => (
              <li key={s.id} className="group mb-1 cursor-pointer rounded-md border p-2" onClick={() => void openService(s.id)}
                style={{ borderColor: serviceId === s.id ? 'var(--color-brand)' : 'transparent', background: serviceId === s.id ? 'var(--color-panel-2)' : undefined }}>
                <div className="flex items-center gap-1">
                  <span className="min-w-0 flex-1 truncate font-semibold">{live?.serviceId === s.id && live.live ? <span className="live-dot" aria-label="live" /> : null}{s.name}</span>
                </div>
                <div className="flex items-center text-xs text-muted">
                  <span className="flex-1">{t('svc.slides', { n: s.id === serviceId ? slides.length : (s.slideCount ?? 0) })}</span>
                  {!volunteer && <span className="hidden gap-1 group-hover:flex">
                    <button className="btn btn-ghost px-1 py-0" title={t('common.rename')} onClick={(e) => { e.stopPropagation(); open({ kind: 'rename', id: s.id, name: s.name }, s.name); }}><Ic icon={Pencil} size={14} /></button>
                    <button className="btn btn-ghost px-1 py-0" title={t('svc.duplicate')} onClick={(e) => { e.stopPropagation(); open({ kind: 'dup', id: s.id, name: s.name }, `${s.name} (2)`); }}><Ic icon={Copy} size={14} /></button>
                    <button className="btn btn-ghost btn-danger px-1 py-0" disabled={safe.active} title={safe.active ? t('safe.locked') : t('common.delete')} onClick={(e) => { e.stopPropagation(); open({ kind: 'delete', id: s.id, name: s.name }); }}><Ic icon={Trash2} size={14} /></button>
                  </span>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>}

      {serviceId ? (volunteer ? <VolunteerView /> : <Production />)
        : services.length === 0 && !volunteer ? <GettingStarted onCreate={() => open({ kind: 'new' })} onImport={() => setImporting(true)} />
        : <div className="flex flex-1 items-center justify-center text-muted">{volunteer ? t('vol.noService') : t('svc.pick')}</div>}

      <ImportProgram open={importing} onOpenChange={setImporting} />
      <Modal open={!!dlg} onOpenChange={(o) => !o && setDlg(null)} title={dlg?.kind === 'new' ? t('svc.new') : dlg?.kind === 'rename' ? t('common.rename') : dlg?.kind === 'dup' ? t('svc.duplicate') : t('common.delete')}>
        {dlg?.kind === 'delete' ? <p className="mt-0 text-muted"><strong>{dlg.name}</strong><br />{t('svc.deleteConfirm')}</p> : (
          <><label className="lbl">{t('svc.name')}</label><input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && void submit()} /></>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn" onClick={() => setDlg(null)}>{t('common.cancel')}</button>
          <button className={dlg?.kind === 'delete' ? 'btn btn-live' : 'btn btn-primary'} disabled={dlg?.kind !== 'delete' && !name.trim()} onClick={() => void submit()}>
            {dlg?.kind === 'delete' ? t('common.delete') : dlg?.kind === 'new' ? t('common.create') : t('common.save')}
          </button>
        </div>
      </Modal>
    </div>
  );
}
