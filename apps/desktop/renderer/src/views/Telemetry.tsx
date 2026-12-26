import { useEffect, useState } from 'react';
import { telemetryApi, type TelemetryStatus } from '../api';
import { useStore, useT } from '../store';

function useTelemetry() {
  const [status, setStatus] = useState<TelemetryStatus | null>(null);
  useEffect(() => { void telemetryApi.get().then(setStatus).catch(() => {}); }, []);
  return [status, setStatus] as const;
}

/** Cartão nas Configurações: ligar, escolher o que vai e apagar o que foi enviado. */
export function TelemetryCard() {
  const t = useT();
  const locale = useStore((s) => s.locale);
  const [status, setStatus] = useTelemetry();
  const [message, setMessage] = useState('');
  if (!status?.configured) return null;
  const set = (enabled: boolean, identity: boolean) => { setMessage(''); void telemetryApi.set(enabled, identity).then(setStatus); };
  return (
    <section className="page-card page-span" data-testid="telemetry-card">
      <label className="lbl mt-0">{t('tel.title')}</label>
      <p className="mb-2 text-xs text-muted">{t('tel.what')} {t('tel.never')}</p>
      <label className="flex items-center gap-2"><input type="checkbox" style={{ width: 'auto' }} checked={status.enabled} onChange={(e) => set(e.target.checked, status.shareIdentity)} />{t('tel.send')}</label>
      <label className="mt-1 flex items-center gap-2"><input type="checkbox" style={{ width: 'auto' }} disabled={!status.enabled} checked={status.shareIdentity} onChange={(e) => set(status.enabled, e.target.checked)} />{t('tel.identity')}</label>
      {status.enabled && (
        <div className="mt-2 text-xs text-muted">
          <div>{status.lastSentAt ? t('tel.last').replace('{time}', new Date(status.lastSentAt).toLocaleString(locale)) : t('tel.notYet')}</div>
          {status.lastError && <div className="text-warn">{t('tel.failed')}</div>}
          <div className="break-all">{t('tel.id')}: {status.installationId}</div>
        </div>
      )}
      <button className="btn btn-danger mt-2" onClick={() => void telemetryApi.forget().then((s) => { setStatus(s); setMessage(t('tel.forgotten')); }).catch(() => setMessage(t('tel.failed')))}>{t('tel.forget')}</button>
      {message && <div className="mt-1 text-xs text-muted">{message}</div>}
    </section>
  );
}

/** Pergunta uma só vez, num cartão que não bloqueia o culto. */
export function TelemetryPrompt() {
  const t = useT();
  const volunteer = useStore((s) => s.mode === 'volunteer');
  const onAir = useStore((s) => !!s.live?.live);
  // com um pedido de ativação por decidir, o envio do estado já está explicado no formulário
  const activating = useStore((s) => s.activation?.required ?? true);
  const requested = useStore((s) => !!s.activation?.request);
  const [status, setStatus] = useTelemetry();
  if (activating || requested || !status?.configured || status.decided || volunteer || onAir) return null;
  const answer = (yes: boolean) => void telemetryApi.set(yes, false).then(setStatus);
  return (
    <div className="page-card fixed bottom-4 right-4 z-30 max-w-sm shadow-lg" data-testid="telemetry-prompt">
      <strong>{t('tel.ask')}</strong>
      <p className="my-2 text-xs text-muted">{t('tel.what')} {t('tel.never')}</p>
      <div className="flex gap-2">
        <button className="btn btn-primary" onClick={() => answer(true)}>{t('tel.yes')}</button>
        <button className="btn" onClick={() => answer(false)}>{t('tel.no')}</button>
      </div>
    </div>
  );
}
