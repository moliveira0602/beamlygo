import { useEffect, useState } from 'react';
import { api, type RemoteInfo } from '../api';
import type { OutputInfo } from '../bridge';
import { useT } from '../store';
import { RemoteCard } from './RemoteCard';
import { StageCard } from './StageCard';

function Outputs() {
  const t = useT();
  const [outs, setOuts] = useState<OutputInfo[]>([]);
  const bridge = window.beamly;
  const load = () => bridge?.outputs.list().then(setOuts);
  useEffect(() => { void load(); return bridge?.outputs.onChange(() => void load()); }, []);
  if (!bridge) return null;
  return (
    <section className="mb-8">
      <h3>{t('dev.outputs')}</h3>
      <div className="grid max-w-3xl gap-2">
        {outs.map((o) => (
          <div key={o.id} className="flex items-center gap-3 rounded-md border border-line bg-panel p-3">
            <div className="flex-1">
              <div className="font-semibold">{o.label || t('dev.outputName', { id: o.id })} {o.primary && <span className="kbd">{t('dev.primary')}</span>}</div>
              <div className="text-xs text-muted">{o.width}×{o.height} @{o.scale}x</div>
            </div>
            <button className="btn" onClick={() => void bridge.outputs.test(o.id)}>{t('dev.test')}</button>
            {o.open
              ? <button className="btn btn-live" onClick={() => void bridge.outputs.close(o.id)}>{t('dev.outputClose')}</button>
              : <button className="btn btn-primary" onClick={() => void bridge.outputs.open(o.id)}>{t('dev.outputOpen')}</button>}
          </div>
        ))}
      </div>
    </section>
  );
}

export function DevicesView() {
  const t = useT();
  const [info, setInfo] = useState<RemoteInfo | null>(null);
  useEffect(() => { void api.remoteInfo().then(setInfo).catch(() => setInfo(null)); }, []);
  return (
    <div className="flex-1 overflow-auto p-6">
      <h2 className="mt-0">{t('nav.devices')}</h2>
      <Outputs />
      <RemoteCard info={info} setInfo={setInfo} />
      <StageCard info={info} />
    </div>
  );
}
