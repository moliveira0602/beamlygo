import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Ban, KeyRound } from 'lucide-react';
import { activationApi, ApiError, type ActivationForm } from '../api';
import { useStore, useT } from '../store';
import { Ic, Modal } from '../ui';

const EMPTY: ActivationForm = { churchName: '', city: '', contactName: '', email: '', phone: '' };

/** Faixa no topo enquanto a instalação não estiver ativada, com o formulário do pedido. */
export function Activation() {
  const t = useT();
  const activation = useStore((s) => s.activation);
  const open = useStore((s) => s.activationOpen);
  const setOpen = useStore((s) => s.setActivationOpen);
  const notify = useStore((s) => s.notify);
  const refresh = useStore((s) => s.refresh);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const status = activation?.status;
  const before = useRef(status);

  useEffect(() => {
    if (before.current && before.current !== 'active' && status === 'active') { notify(t('act.done')); setOpen(false); }
    // na primeira vez o pedido aparece sozinho; pode fechar-se e continuar a preparar
    if (before.current === undefined && status === 'none') setOpen(true);
    before.current = status;
  }, [status, notify, setOpen, t]);
  useEffect(() => { if (open) { setForm(activation?.request ?? EMPTY); setError(''); } }, [open, activation?.request]);

  if (activation?.blocked) {
    const recheck = async () => {
      setBusy(true);
      try { await activationApi.check(); await refresh('activation'); } catch { notify(t('act.offline')); }
      setBusy(false);
    };
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-panel-2 px-4 py-2 text-sm" role="alert" data-testid="blocked-bar">
        <span className="flex min-w-0 flex-1 items-center gap-2"><Ic icon={Ban} /><span>{t('block.bar')}</span></span>
        <button className="btn" disabled={busy} onClick={() => void recheck()}>{t('act.check')}</button>
      </div>
    );
  }
  if (!activation?.required) return null;
  const failed = (e: unknown) => t(e instanceof ApiError && e.code === 'try_later' ? 'act.later' : 'act.offline');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { await activationApi.request(form); await refresh('activation'); setOpen(false); }
    catch (err) { setError(failed(err)); }
    setBusy(false);
  };
  const check = async () => {
    setBusy(true);
    try {
      const s = await activationApi.check();
      await refresh('activation');
      if (s.status === 'pending') notify(t('act.still'));
    } catch (err) { notify(failed(err)); }
    setBusy(false);
  };
  const field = (key: keyof ActivationForm, label: string, max: number, type = 'text') => (
    <label className="lbl">{label}
      <input className="mt-1 w-full" type={type} maxLength={max} required={key !== 'phone'} value={form[key]} data-testid={`act-${key}`} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </label>
  );
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-panel-2 px-4 py-2 text-sm" role="status" data-testid="activation-bar">
        <span className="flex min-w-0 flex-1 items-center gap-2"><Ic icon={KeyRound} /><span>{t(status === 'pending' ? 'act.pending' : status === 'denied' ? 'act.denied' : 'act.needed')}</span></span>
        {status === 'none'
          ? <button className="btn btn-primary" data-testid="act-open" onClick={() => setOpen(true)}>{t('act.ask')}</button>
          : <button className="btn" data-testid="act-check" disabled={busy} onClick={() => void check()}>{t('act.check')}</button>}
      </div>
      <Modal open={open && status === 'none'} onOpenChange={setOpen} title={t('act.title')} sticky>
        <form onSubmit={(e) => void submit(e)} data-testid="act-form">
          <p className="text-sm text-muted">{t('act.intro')}</p>
          {field('contactName', t('act.name'), 80)}
          {field('churchName', t('profile.name'), 120)}
          {field('city', t('profile.city'), 80)}
          {field('email', t('profile.email'), 120, 'email')}
          {field('phone', t('act.phone'), 40, 'tel')}
          <p className="mt-3 text-xs text-muted">{t('act.privacy')}</p>
          {error && <p className="mt-2 text-sm text-warn" role="alert">{error}</p>}
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" className="btn" onClick={() => setOpen(false)}>{t('act.notNow')}</button>
            <button type="submit" className="btn btn-primary" data-testid="act-send" disabled={busy}>{t('act.send')}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}
