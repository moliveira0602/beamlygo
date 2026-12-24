import { momentView, plannedTotalSeconds, type MomentView } from '@beamly/core';
import type { MessageKey } from '@beamly/i18n';
import { MOMENT_KINDS, MomentState, type Moment, type MomentKind } from '@beamly/protocol';
import { useState } from 'react';
import { api } from '../api';
import { useSafe, useStore, useT } from '../store';
import { ArrowDown, ArrowUp, Lock } from 'lucide-react';
import { Ic } from '../ui';

export const VIEW_COLOR: Record<MomentView, string> = {
  pending: 'var(--color-muted)', prepared: 'var(--color-brand)', in_progress: 'var(--color-live)', done: 'var(--color-preview)', skipped: '#6b7280',
};

export const fmtDuration = (sec: number) => { const m = Math.round(sec / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`; };

/** Estado mostrado de cada momento (em curso = há um slide dele no ar). */
export function useMomentViews() {
  const slides = useStore((s) => s.slides);
  const moments = useStore((s) => s.moments);
  const liveId = useStore((s) => s.live?.live?.slideId ?? null);
  const liveMoment = liveId ? slides.find((s) => s.id === liveId)?.momentId ?? null : null;
  return (m: Moment): MomentView => momentView(m.state, liveMoment === m.id && moments.some((x) => x.id === m.id));
}

export function StateChip({ view }: { view: MomentView }) {
  const t = useT();
  return <span className="rounded-full border px-2 py-0.5 text-[11px] uppercase tracking-wide" style={{ color: VIEW_COLOR[view], borderColor: VIEW_COLOR[view] }} data-testid="moment-state" data-state={view}>{t(`flow.state.${view}` as MessageKey)}</span>;
}

export function FlowPanel() {
  const t = useT();
  const safe = useSafe();
  const { serviceId, moments, slides, send, guarded, openService } = useStore();
  const viewOf = useMomentViews();
  const [open, setOpen] = useState<string | null>(null);
  const [kind, setKind] = useState<MomentKind>('custom');
  const reload = async () => { if (serviceId) await openService(serviceId); };
  if (!serviceId) return null;

  const createDefault = async () => {
    for (const k of ['welcome', 'prayer', 'worship', 'announcements', 'offering', 'sermon', 'closing'] as const) {
      await api.createMoment(serviceId, { kind: k, title: t(`flow.kind.${k}` as MessageKey) });
    }
    await reload();
  };
  const move = async (i: number, d: -1 | 1) => {
    const ids = moments.map((m) => m.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    await api.reorderMoments(serviceId, ids);
    await reload();
  };
  const patch = async (id: string, p: Parameters<typeof api.patchMoment>[1]) => { await api.patchMoment(id, p); await useStore.getState().refresh('moments'); };

  return (
    <div className="flex-1 overflow-auto p-3" data-testid="flow-panel">
      {moments.length === 0 ? (
        <div className="py-4 text-center text-muted">
          <p className="mt-0">{t('flow.empty')}</p>
          <button className="btn btn-primary" onClick={() => void createDefault()} data-testid="flow-default">{t('flow.createDefault')}</button>
        </div>
      ) : (
        <div className="mb-2 flex items-center justify-between text-xs text-muted">
          <span data-testid="flow-total">{t('flow.total', { time: fmtDuration(plannedTotalSeconds(moments)) })}</span>
        </div>
      )}

      <ul className="m-0 list-none p-0">
        {moments.map((m, i) => {
          const count = slides.filter((s) => s.momentId === m.id).length;
          const first = slides.find((s) => s.momentId === m.id);
          const isOpen = open === m.id;
          return (
            <li key={m.id} className="mb-2 rounded-md border border-line bg-panel p-2" data-testid="moment" data-moment={m.id}>
              <div className="flex items-center gap-2">
                <button className="min-w-0 flex-1 border-0 bg-transparent p-0 text-left" onClick={() => setOpen(isOpen ? null : m.id)} aria-expanded={isOpen}>
                  <div className="truncate font-semibold">{m.title}</div>
                  <div className="truncate text-[11px] text-muted">
                    {t(`flow.kind.${m.kind}` as MessageKey)}{m.responsible ? ` · ${m.responsible}` : ''} · {count === 1 ? t('flow.slide1') : t('flow.slides', { n: count })}{m.plannedSeconds ? ` · ${fmtDuration(m.plannedSeconds)}` : ''}
                  </div>
                </button>
                <StateChip view={viewOf(m)} />
              </div>
              <div className="mt-1.5 flex gap-1">
                <button className="btn px-2 py-1 text-xs" disabled={!first} onClick={() => first && send({ type: 'preview.select', slideId: first.id })}>{t('flow.preview')}</button>
                <button className="btn px-2 py-1 text-xs" title={t('flow.up')} disabled={i === 0} onClick={() => void move(i, -1)} aria-label={t('flow.up')}><Ic icon={ArrowUp} size={14} /></button>
                <button className="btn px-2 py-1 text-xs" title={t('flow.down')} disabled={i === moments.length - 1} onClick={() => void move(i, 1)} aria-label={t('flow.down')}><Ic icon={ArrowDown} size={14} /></button>
              </div>
              {isOpen && (
                <div className="mt-2 border-t border-line pt-2">
                  <label className="lbl">{t('flow.title')}</label>
                  <input defaultValue={m.title} onBlur={(e) => e.target.value.trim() && e.target.value !== m.title && void patch(m.id, { title: e.target.value })} />
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="lbl">{t('flow.type')}</label>
                      <select value={m.kind} onChange={(e) => void patch(m.id, { kind: e.target.value as MomentKind })}>
                        {MOMENT_KINDS.map((k) => <option key={k} value={k}>{t(`flow.kind.${k}` as MessageKey)}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="lbl">{t('flow.state')}</label>
                      <select value={m.state} onChange={(e) => void patch(m.id, { state: e.target.value as Moment['state'] })} data-testid="moment-state-select">
                        {MomentState.options.map((st) => <option key={st} value={st}>{t(`flow.state.${st}` as MessageKey)}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="lbl">{t('flow.responsible')}</label>
                      <input defaultValue={m.responsible} onBlur={(e) => e.target.value !== m.responsible && void patch(m.id, { responsible: e.target.value })} />
                    </div>
                    <div>
                      <label className="lbl">{t('flow.minutes')}</label>
                      <input type="number" min={0} max={600} defaultValue={Math.round(m.plannedSeconds / 60)} onBlur={(e) => { const s = Math.max(0, Math.min(600, Number(e.target.value) || 0)) * 60; if (s !== m.plannedSeconds) void patch(m.id, { plannedSeconds: s }); }} />
                    </div>
                  </div>
                  <label className="lbl"><Ic icon={Lock} /> {t('flow.notes')}</label>
                  <textarea rows={3} defaultValue={m.notes} onBlur={(e) => e.target.value !== m.notes && void patch(m.id, { notes: e.target.value })} data-testid="moment-notes" />
                  <div className="mt-1 text-xs text-muted">{t('flow.notesHint')}</div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-xs text-muted">{t('flow.deleteHint')}</span>
                    <button className="btn btn-danger px-2 py-1 text-xs" disabled={safe.active} title={safe.active ? t('safe.locked') : undefined}
                      onClick={async () => { if (await guarded(() => api.deleteMoment(m.id))) { setOpen(null); await reload(); } }}>{t('flow.delete')}</button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {moments.length > 0 && (
        <div className="mt-3 flex gap-2">
          <select value={kind} onChange={(e) => setKind(e.target.value as MomentKind)} className="flex-1">
            {MOMENT_KINDS.map((k) => <option key={k} value={k}>{t(`flow.kind.${k}` as MessageKey)}</option>)}
          </select>
          <button className="btn" onClick={async () => { await api.createMoment(serviceId, { kind, title: t(`flow.kind.${kind}` as MessageKey) }); await reload(); }}>{t('flow.add')}</button>
        </div>
      )}
      {moments.length > 0 && <p className="mb-0 mt-3 text-xs text-muted">{t('flow.autoDone')}</p>}
    </div>
  );
}
