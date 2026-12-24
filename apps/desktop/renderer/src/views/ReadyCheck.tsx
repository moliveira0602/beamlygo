import type { MessageKey } from '@beamly/i18n';
import type { ReadyItem, ReadyReport } from '@beamly/protocol';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useStore, useT } from '../store';
import { Ic, Modal } from '../ui';
import { CircleCheck, CircleX, Info, TriangleAlert } from 'lucide-react';

const ICON = { critical: CircleX, attention: TriangleAlert, info: Info, ok: CircleCheck } as const;
const COLOR = { critical: 'var(--color-live)', attention: 'var(--color-warn)', info: 'var(--color-muted)', ok: 'var(--color-preview)' } as const;
const STATUS_COLOR = { ready: 'var(--color-preview)', attention: 'var(--color-warn)', critical: 'var(--color-live)' } as const;

export function ReadyCheck() {
  const t = useT();
  const { serviceId, slides, live, status, send, openService, guarded } = useStore();
  const [report, setReport] = useState<ReadyReport | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (deep = false) => {
    if (!serviceId) return;
    setBusy(true);
    try { setReport(await api.ready(serviceId, deep)); } catch { /* servidor a reiniciar: mantém o último relatório */ } finally { setBusy(false); }
  }, [serviceId]);

  // Verificação rápida automática: ao abrir o culto, ao editar e a cada 20 s (o Display pode ligar/desligar).
  const rev = slides.map((s) => `${s.id}:${s.rev}`).join(',');
  useEffect(() => {
    setReport(null);
    void run();
    const id = setInterval(() => void run(), 20_000);
    return () => clearInterval(id);
  }, [run, rev, live?.recovery, status]);

  const fix = async (item: ReadyItem) => {
    const ids = item.slideIds ?? [];
    if (item.code === 'media_missing' || item.code === 'media_corrupt') {
      for (const id of ids) {
        const s = slides.find((x) => x.id === id);
        if (s) await api.updateSlide(id, { ...s.content, backgroundMediaId: null, backgroundKind: null });
      }
    } else if (item.code === 'slide_empty') {
      for (const id of ids) if (!(await guarded(() => api.removeSlide(id)))) break;
    } else if (item.code === 'slide_long' && ids[0]) {
      send({ type: 'preview.select', slideId: ids[0] });
      setOpen(false);
      return;
    } else if (item.code === 'no_display') {
      const outs = await window.beamly?.outputs.list();
      const target = outs?.find((o) => !o.primary && !o.open && o.role === 'public');
      if (target) await window.beamly!.outputs.open(target.id);
      await new Promise((r) => setTimeout(r, 1500));
    }
    if (serviceId) await openService(serviceId);
    await run();
  };

  const label = (c: string): MessageKey => `ready.c.${c}` as MessageKey;
  const fixLabel = (c: string): MessageKey | null =>
    c === 'media_missing' || c === 'media_corrupt' ? 'ready.fix.clearBg' : c === 'slide_empty' ? 'ready.fix.removeEmpty' : c === 'slide_long' ? 'ready.fix.show' : c === 'no_display' ? 'ready.fix.openOutput' : null;

  // Só o projetor por ligar não é um "problema" do culto: diz-se o que falta, sem alarme.
  const serious = report?.items.filter((i) => i.severity === 'critical') ?? [];
  const onlyProjector = serious.length === 1 && serious[0]!.code === 'no_display';
  const st = report?.status;
  const badgeColor = onlyProjector ? STATUS_COLOR.attention : st ? STATUS_COLOR[st] : '#555';
  const badgeText = onlyProjector ? t('ready.projectorOff') : st ? `${t('ready.title')} · ${t(`ready.status.${st}` as MessageKey)}` : t('ready.title');
  return (
    <>
      <button className="btn" onClick={() => { setOpen(true); void run(); }} title={t('ready.title')} data-testid="ready-badge" data-status={st ?? 'unknown'}>
        <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: badgeColor }} />
        {badgeText}
      </button>

      <Modal open={open} onOpenChange={setOpen} title={`${t('ready.title')}${st ? ' — ' + t(`ready.status.${st}` as MessageKey) : ''}`}>
        <ul className="m-0 mb-3 list-none p-0" data-testid="ready-items">
          {report?.items.map((it) => {
            const fl = fixLabel(it.code);
            return (
              <li key={it.code} className="flex items-start gap-2 border-b border-line py-2 text-[13px]">
                <span style={{ color: COLOR[it.severity] }} className="w-4 text-center font-bold"><Ic icon={ICON[it.severity]} /></span>
                <span className="flex-1">{t(label(it.code), it.params)}</span>
                {fl && it.severity !== 'ok' && <button className="btn px-2 py-1 text-xs" onClick={() => void fix(it)}>{t(fl)}</button>}
              </li>
            );
          })}
        </ul>
        <p className="mt-0 text-xs text-muted">{t('ready.scope')}</p>
        <div className="flex items-center justify-end gap-2">
          {report && <span className="mr-auto text-xs text-muted">{t('ready.checkedAt', { time: new Date(report.checkedAt).toLocaleTimeString() })}{report.deep ? ' · ✓✓' : ''}</span>}
          <button className="btn" disabled={busy} onClick={() => void run(true)}>{t('ready.deep')}</button>
          <button className="btn btn-primary" disabled={busy} onClick={() => void run()}>{t('ready.run')}</button>
        </div>
      </Modal>
    </>
  );
}
