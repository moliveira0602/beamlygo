import { Lock, LockOpen } from 'lucide-react';
import { api } from '../api';
import { useSafe, useStore, useT } from '../store';

/** Interruptor do Safe Mode. Com conteúdo no ar fica ativo à força; limpar o ecrã liberta-o. */
export function SafeToggle() {
  const t = useT();
  const safe = useSafe();
  const refresh = useStore((s) => s.refresh);
  const toggle = async () => { await api.setSafe(!safe.manual); await refresh('safe'); };
  const label = safe.reason === 'on_air' && !safe.manual ? t('safe.onAir') : safe.active ? t('safe.on') : t('safe.off');
  return (
    <button
      className="btn side-btn" data-testid="safe-toggle" data-active={safe.active} data-reason={safe.reason ?? ''}
      aria-pressed={safe.manual} title={t(safe.active ? 'safe.hintOn' : 'safe.hintOff')} onClick={() => void toggle()}
      style={{ borderColor: safe.active ? 'var(--color-warn)' : undefined, color: safe.active ? 'var(--color-warn)' : undefined }}
    >
      {safe.active ? <Lock size={16} strokeWidth={1.75} aria-hidden /> : <LockOpen size={16} strokeWidth={1.75} aria-hidden />}
      <span>{label}</span>
    </button>
  );
}
