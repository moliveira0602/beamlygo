import QRCode from 'qrcode';
import { useCallback, useEffect, useState } from 'react';
import { api, type RemoteInfo, type RemotePair } from '../api';
import { useT } from '../store';
import { TriangleAlert } from 'lucide-react';
import { Ic } from '../ui';

/**
 * Código + QR de emparelhamento (2 min, uso único) para um telemóvel de controlo ou um monitor de palco.
 * O código vai no fragmento do URL; o layout do palco, na query (nunca segredos na query).
 */
export function PairBox({ info, role, layout, testId }: { info: RemoteInfo; role: 'remote' | 'stage'; layout?: string; testId: string }) {
  const t = useT();
  const [pair, setPair] = useState<RemotePair | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [ipIdx, setIpIdx] = useState(0);
  const [left, setLeft] = useState(0);

  const newCode = useCallback(async () => {
    const label = role === 'stage' ? 'Palco' : 'Remote';
    const p = await api.remotePair(`${label} ${new Date().toLocaleTimeString().slice(0, 5)}`, role, layout).catch(() => null);
    setPair(p); setIpIdx(0);
  }, [role, layout]);

  // O código só é gerado enquanto o Remote está ligado; ao desligar, desaparece.
  useEffect(() => { if (info.enabled) void newCode(); else { setPair(null); setQr(null); } }, [info.enabled, newCode]);

  const url = pair?.urls[ipIdx]?.url ?? null;
  useEffect(() => {
    if (!url) { setQr(null); return; }
    void QRCode.toDataURL(url, { margin: 2, width: 260, errorCorrectionLevel: 'M', color: { dark: '#0b0d10', light: '#ffffff' } }).then(setQr);
  }, [url]);

  useEffect(() => {
    if (!pair) return;
    const tick = () => setLeft(Math.max(0, Math.round((new Date(pair.expiresAt).getTime() - Date.now()) / 1000)));
    tick(); const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [pair]);

  if (info.addresses.length === 0) return <div className="text-warn"><Ic icon={TriangleAlert} /> {t('remote.noNetwork')}</div>;
  return (
    <div className="flex flex-wrap gap-6">
      <div className="text-center">
        <div className="mb-1 text-xs text-muted">{t('remote.scan')}</div>
        <div className="rounded-md bg-white p-1" style={{ width: 268, height: 268, opacity: left > 0 ? 1 : 0.25 }}>
          {qr && <img src={qr} alt="QR" width={260} height={260} />}
        </div>
        <div className="mt-1 text-xs" style={{ color: left > 0 ? 'var(--color-muted)' : 'var(--color-live)' }}>{left > 0 ? t('remote.expires', { s: left }) : t('remote.expiredCode')}</div>
        <button className="btn mt-2" onClick={() => void newCode()}>↻ {t('remote.refresh')}</button>
      </div>
      <div className="min-w-[220px] flex-1">
        <div className="text-xs text-muted">{t('remote.code')}</div>
        <div className="my-1 text-4xl font-bold tracking-[0.25em] text-brand" data-testid={testId}>{pair?.code ?? '…'}</div>
        {info.addresses.length > 1 && (
          <><label className="lbl">{t('remote.network')}</label>
            <select value={ipIdx} onChange={(e) => setIpIdx(Number(e.target.value))}>{info.addresses.map((a, i) => <option key={a.ip} value={i}>{a.iface} · {a.ip}</option>)}</select></>
        )}
        <div className="mt-2 break-all text-xs text-muted">{t('remote.orType', { url: pair ? `http://${pair.urls[ipIdx]?.ip}:${info.port}/${role}/` : '' })}</div>
        <div className="mt-2 text-xs text-muted">{t('remote.session', { h: pair?.sessionHours ?? info.sessionHours ?? 12 })}</div>
      </div>
    </div>
  );
}
