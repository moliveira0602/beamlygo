import { useMemo, useState } from 'react';
import { MAX_TIMERS, formatClock, liveTimerReading, parseDuration } from '@beamly/core';
import type { TimerDto } from '@beamly/protocol';
import { useNow } from '@beamly/ui';
import { Monitor, MonitorOff, Pause, Play, RotateCcw, Timer as TimerIcon, Trash2 } from 'lucide-react';
import { api } from '../api';
import { useStore, useT } from '../store';
import { EmptyState, Ic } from '../ui';

const PRESETS = [5, 10, 15, 30, 45];

/** Relógio de um cronómetro: lê o tempo do servidor e soma o que passou desde que chegou. */
export function useTimerClock(t: TimerDto) {
  const { timersAt } = useStore();
  const now = useNow(250, t.running);
  const r = liveTimerReading(t, timersAt, now);
  return { ...r, text: t.mode === 'down' && r.overrun ? `+${formatClock(-r.seconds)}` : formatClock(Math.max(0, r.seconds)) };
}

function TimerRow({ t }: { t: TimerDto }) {
  const T = useT();
  const send = useStore((s) => s.send);
  const notify = useStore((s) => s.notify);
  const c = useTimerClock(t);
  const state = c.done && t.mode === 'down' ? (c.overrun ? T('tm.overtime') : T('tm.done')) : t.running ? T('tm.running') : '';
  const fail = (e: unknown) => notify(String((e as Error).message ?? e));
  return (
    <li className="tm-row" data-testid="timer-row" data-running={t.running} style={{ borderColor: t.projected ? 'var(--color-brand)' : undefined }}>
      <div className="tm-head">
        <strong className="truncate">{t.label}</strong>
        {t.projected && <span className="tm-flag">{T('tm.projected')}</span>}
      </div>
      <div className={`tm-clock ${c.overrun ? 'over' : ''}`} data-testid="timer-clock" aria-live="off">{c.text}</div>
      <div className="tm-sub">{t.mode === 'down' ? formatClock(t.durationSeconds) : '↑'}{state && ` · ${state}`}</div>
      <div className="tm-actions">
        {t.running
          ? <button className="btn" data-testid="timer-pause" onClick={() => send({ type: 'timer.pause', id: t.id })}><Ic icon={Pause} /> {T('tm.pause')}</button>
          : <button className="btn btn-go" data-testid="timer-start" onClick={() => send({ type: 'timer.start', id: t.id })}><Ic icon={Play} /> {T('tm.start')}</button>}
        <button className="btn" data-testid="timer-reset" title={T('tm.reset')} aria-label={T('tm.reset')} onClick={() => send({ type: 'timer.reset', id: t.id })}><Ic icon={RotateCcw} /></button>
        <button className="btn" data-testid="timer-project" aria-pressed={t.projected} title={T(t.projected ? 'tm.unproject' : 'tm.project')} aria-label={T(t.projected ? 'tm.unproject' : 'tm.project')}
          style={{ borderColor: t.projected ? 'var(--color-brand)' : undefined }} onClick={() => void api.projectTimer(t.id, !t.projected).catch(fail)}><Ic icon={t.projected ? MonitorOff : Monitor} /></button>
        <button className="btn" data-testid="timer-remove" title={T('tm.remove')} aria-label={T('tm.remove')} onClick={() => void api.deleteTimer(t.id).catch(fail)}><Ic icon={Trash2} /></button>
      </div>
    </li>
  );
}

function NewTimer() {
  const T = useT();
  const notify = useStore((s) => s.notify);
  const [label, setLabel] = useState('');
  const [mode, setMode] = useState<'down' | 'up'>('down');
  const [dur, setDur] = useState('');
  const [error, setError] = useState(false);
  const seconds = mode === 'up' ? 0 : parseDuration(dur);
  const ok = label.trim().length > 0 && (mode === 'up' || seconds !== null);
  const create = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!ok) { setError(true); return; }
    try {
      await api.createTimer({ label: label.trim(), mode, durationSeconds: seconds ?? 0 });
      setLabel(''); setDur(''); setError(false);
    } catch (err) { notify(String((err as Error).message ?? err).includes('409') ? T('tm.limit') : String((err as Error).message ?? err)); }
  };
  return (
    <form className="tm-new" onSubmit={create} data-testid="timer-new">
      <strong>{T('tm.add')}</strong>
      <label className="tm-f">{T('tm.label')}
        <input value={label} maxLength={60} placeholder={T('tm.labelPh')} onChange={(e) => setLabel(e.target.value)} data-testid="timer-label" />
      </label>
      <div className="tm-modes" role="radiogroup" aria-label={T('tm.mode')}>
        <button type="button" role="radio" aria-checked={mode === 'down'} className="chip" data-active={mode === 'down'} onClick={() => setMode('down')} data-testid="timer-mode-down">{T('tm.down')}</button>
        <button type="button" role="radio" aria-checked={mode === 'up'} className="chip" data-active={mode === 'up'} onClick={() => setMode('up')} data-testid="timer-mode-up">{T('tm.up')}</button>
      </div>
      {mode === 'down' && (
        <div className="tm-f">
          <label>{T('tm.duration')}
            <input value={dur} inputMode="numeric" placeholder="30" onChange={(e) => setDur(e.target.value)} aria-invalid={error && seconds === null} data-testid="timer-duration" />
          </label>
          <div className="tm-presets">{PRESETS.map((m) => <button type="button" key={m} className="chip" onClick={() => setDur(String(m))}>{m} min</button>)}</div>
          <small className="muted">{error && seconds === null ? T('tm.invalid') : T('tm.durationHint')}</small>
        </div>
      )}
      <button className="btn btn-go" type="submit" disabled={!label.trim()} data-testid="timer-create">{T('tm.create')}</button>
    </form>
  );
}

/** Separador "Cronómetros" do painel de produção. */
export function TimersPanel() {
  const T = useT();
  const timers = useStore((s) => s.timers);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3" data-testid="timers-panel">
      {timers.length === 0
        ? <EmptyState icon={TimerIcon} title={T('tm.tab')} text={T('tm.empty')} />
        : <ul className="tm-list">{timers.map((t) => <TimerRow key={t.id} t={t} />)}</ul>}
      {timers.length < MAX_TIMERS && <NewTimer />}
      <p className="muted m-0 text-[12px]">{T('tm.hint')}</p>
    </div>
  );
}

/** Pastilhas na barra de controlo: os cronómetros que estão a correr, sempre à vista. */
export function TimerChips() {
  const T = useT();
  const timers = useStore((s) => s.timers); // seletor estável: filtrar dentro do seletor devolveria uma lista nova a cada leitura
  const running = useMemo(() => timers.filter((t) => t.running), [timers]);
  if (running.length === 0) return null;
  return <div className="tm-chips" aria-label={T('tm.chips')} data-testid="timer-chips">{running.slice(0, 3).map((t) => <Chip key={t.id} t={t} />)}</div>;
}
function Chip({ t }: { t: TimerDto }) {
  const c = useTimerClock(t);
  return <span className={`tm-chip ${c.overrun ? 'over' : ''}`} title={t.label}><Ic icon={TimerIcon} size={13} /> <span className="truncate">{t.label}</span> <b>{c.text}</b></span>;
}
