import * as Switch from '@radix-ui/react-switch';
import { useState } from 'react';
import { api, type RemoteDiag, type RemoteInfo } from '../api';
import { useSafe, useStore, useT } from '../store';
import { PairBox } from './PairBox';
import { CircleCheck, CircleX } from 'lucide-react';
import { Ic } from '../ui';

export function RemoteCard({ info, setInfo }: { info: RemoteInfo | null; setInfo(i: RemoteInfo): void }) {
  const t = useT();
  const { devices, refresh, guarded } = useStore();
  const safe = useSafe();
  const [diag, setDiag] = useState<RemoteDiag | null>(null);
  const [busy, setBusy] = useState(false);

  const toggle = async (on: boolean) => {
    setBusy(true);
    try { await guarded(async () => { setInfo(await api.remoteEnable(on)); setDiag(null); }); } finally { setBusy(false); }
  };

  const phones = devices.filter((d) => d.role === 'remote' && !d.revokedAt);

  return (
    <section className="mb-8 max-w-3xl">
      <h3>{t('remote.title')}</h3>
      <div className="rounded-md border border-line bg-panel p-4">
        <label className="flex items-start gap-3">
          <Switch.Root checked={!!info?.enabled} disabled={busy || !info || (safe.active && !!info?.enabled)} onCheckedChange={(v) => void toggle(v)} aria-label={t('remote.enable')}
            className="relative mt-0.5 h-6 w-11 shrink-0 rounded-full border border-line" style={{ background: info?.enabled ? 'var(--color-brand)' : 'var(--color-panel-2)' }}>
            <Switch.Thumb className="block h-5 w-5 rounded-full bg-white transition-transform" style={{ transform: `translateX(${info?.enabled ? 21 : 1}px)` }} />
          </Switch.Root>
          <span><strong>{t('remote.enable')}</strong><br /><span className="text-xs text-muted">{t('remote.enableHint')}</span></span>
        </label>

        {info?.enabled && <div className="mt-4"><PairBox info={info} role="remote" testId="remote-code" /></div>}
      </div>

      {info?.enabled && (
        <>
          <h4 className="mb-2 mt-5">{t('remote.paired')}</h4>
          {phones.length === 0 ? <div className="text-muted">{t('remote.none')}</div> : (
            <div className="grid gap-2">
              {phones.map((d) => (
                <div key={d.id} className="flex items-center gap-3 rounded-md border border-line bg-panel p-3">
                  <span className="h-2 w-2 rounded-full" style={{ background: d.online ? 'var(--color-preview)' : '#555' }} />
                  <div className="flex-1"><div className="font-semibold">{d.name}</div>
                    <div className="text-xs text-muted">{d.online ? t('dev.online') : t('dev.offline')}</div></div>
                  <button className="btn btn-danger" onClick={async () => { await api.revoke(d.id); await refresh('devices'); }}>{t('dev.revoke')}</button>
                </div>
              ))}
            </div>
          )}

          <details className="mt-4 rounded-md border border-line bg-panel p-3">
            <summary className="cursor-pointer font-semibold">{t('remote.diag')}</summary>
            <p className="text-[13px] text-muted">{t('remote.diag.tips')}</p>
            <button className="btn" onClick={async () => setDiag(await api.remoteDiag())}>{t('remote.diag.run')}</button>
            {diag && (
              <div className="mt-2 text-[13px]" data-testid="remote-diag" style={{ color: diag.selfCheck === 'ok' ? 'var(--color-preview)' : 'var(--color-live)' }}>
                {diag.selfCheck === 'ok' ? <><Ic icon={CircleCheck} /> {t('remote.diag.ok', { ip: diag.addresses[0]?.ip ?? '', port: diag.port })}</> : <><Ic icon={CircleX} /> {t('remote.diag.fail')}</>}
              </div>
            )}
          </details>
        </>
      )}
    </section>
  );
}
