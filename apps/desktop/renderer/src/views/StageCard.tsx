import { useEffect, useState } from 'react';
import { STAGE_LAYOUT_IDS, type StageLayoutId } from '@beamly/core';
import { api, type RemoteInfo } from '../api';
import { useStore, useT } from '../store';
import { PairBox } from './PairBox';

/** Monitor de palco: janela neste computador e/ou tablets emparelhados pela rede. Só lê; nunca controla o Display. */
export function StageCard({ info }: { info: RemoteInfo | null }) {
  const t = useT();
  const { devices, refresh } = useStore();
  const bridge = window.beamly;
  const [layout, setLayout] = useState<StageLayoutId>('presenter');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!bridge) return;
    const load = () => void bridge.stage.state().then((s) => { setOpen(s.open); setLayout(s.layout as StageLayoutId); });
    load();
    return bridge.stage.onChange(load);
  }, [bridge]);

  const tablets = devices.filter((d) => d.role === 'stage' && !d.revokedAt && d.name !== 'Palco (local)');

  return (
    <section className="mb-8 max-w-3xl" data-testid="stage-card">
      <h3>{t('stage.title')}</h3>
      <div className="rounded-md border border-line bg-panel p-4">
        <p className="mb-3 mt-0 text-[13px] text-muted">{t('stage.hint')}</p>
        <label className="lbl">{t('stage.layout')}</label>
        <select value={layout} data-testid="stage-layout" onChange={(e) => { const v = e.target.value as StageLayoutId; setLayout(v); void bridge?.stage.setLayout(v); }} style={{ maxWidth: 260 }}>
          {STAGE_LAYOUT_IDS.map((id) => <option key={id} value={id}>{t(`stage.layout.${id}` as 'stage.layout.pastor')}</option>)}
        </select>
        {bridge && (
          <div className="mt-3">
            {open
              ? <button className="btn btn-live" data-testid="stage-close" onClick={() => void bridge.stage.close()}>{t('stage.closeLocal')}</button>
              : <button className="btn btn-primary" data-testid="stage-open" onClick={() => void bridge.stage.open(layout)}>{t('stage.openLocal')}</button>}
          </div>
        )}

        <h4 className="mb-2 mt-5">{t('stage.pairTitle')}</h4>
        {info?.enabled ? <PairBox info={info} role="stage" layout={layout} testId="stage-code" /> : <div className="text-[13px] text-muted">{t('stage.needRemote')}</div>}
      </div>

      <h4 className="mb-2 mt-5">{t('stage.paired')}</h4>
      {tablets.length === 0 ? <div className="text-muted">{t('stage.none')}</div> : (
        <div className="grid gap-2">
          {tablets.map((d) => (
            <div key={d.id} className="flex items-center gap-3 rounded-md border border-line bg-panel p-3">
              <span className="h-2 w-2 rounded-full" style={{ background: d.online ? 'var(--color-preview)' : '#555' }} />
              <div className="flex-1"><div className="font-semibold">{d.name}</div>
                <div className="text-xs text-muted">{d.online ? t('dev.online') : t('dev.offline')}</div></div>
              <button className="btn btn-danger" onClick={async () => { await api.revoke(d.id); await refresh('devices'); }}>{t('dev.revoke')}</button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
