import * as Dialog from '@radix-ui/react-dialog';
import type { MessageKey } from '@beamly/i18n';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useStore, useT } from '../store';

/** Cada passo aponta para um elemento que está sempre à vista. O primeiro não aponta para nada. */
const STEPS: ReadonlyArray<{ id: string; target?: string }> = [
  { id: 'welcome' },
  { id: 'services', target: 'nav-services' },
  { id: 'library', target: 'nav-library' },
  { id: 'devices', target: 'nav-devices' },
  { id: 'project', target: 'projection-toggle' },
  { id: 'mode', target: 'mode-volunteer' },
  { id: 'help', target: 'help-open' },
];
const find = (target: string): HTMLElement | null => {
  const el = document.querySelector<HTMLElement>(`[data-testid="${target}"]`);
  return target === 'mode-volunteer' ? el?.parentElement ?? null : el;
};
const PAD = 5;
const GAP = 16;

/** Abre sozinha uma única vez: numa instalação nova, depois do pedido de ativação. Volta a ver-se pela Ajuda. */
export function Tour() {
  const open = useStore((s) => s.tourOpen);
  const setOpen = useStore((s) => s.setTourOpen);
  const activation = useStore((s) => s.activation);
  const asking = useStore((s) => s.activationOpen);
  const live = useStore((s) => s.live);
  const checked = useRef(false);

  useEffect(() => {
    // o formulário de ativação abre no mesmo instante em que o estado chega: lê-se o valor atual, não o do render
    if (checked.current || !activation || !live || useStore.getState().activationOpen) return;
    checked.current = true;
    void api.getSetting<boolean>('app.tour').then(async ({ value }) => {
      if (value) return;
      const s = useStore.getState();
      // quem já usa o Beamly não precisa da visita no meio do trabalho
      if (s.services.length > 0 || s.mode === 'volunteer' || s.live?.live) return;
      setOpen(true);
    }).catch(() => {});
  }, [activation, asking, live, setOpen]);

  const change = (o: boolean) => { setOpen(o); if (!o) void api.setSetting('app.tour', true).catch(() => {}); };
  return <Dialog.Root open={open} onOpenChange={change}><Dialog.Portal><TourCard onClose={() => change(false)} /></Dialog.Portal></Dialog.Root>;
}

function TourCard({ onClose }: { onClose(): void }) {
  const t = useT();
  const [steps] = useState(() => STEPS.filter((s) => !s.target || find(s.target)));
  const [i, setI] = useState(0);
  const [hole, setHole] = useState<DOMRect | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const step = steps[i]!;
  const last = i === steps.length - 1;

  useLayoutEffect(() => {
    const place = () => {
      const r = step.target ? find(step.target)?.getBoundingClientRect() ?? null : null;
      const { offsetWidth: w = 360, offsetHeight: h = 200 } = card.current ?? {};
      const clamp = (v: number, max: number) => Math.max(12, Math.min(v, max - 12));
      setHole(r);
      if (!r) setPos({ left: (innerWidth - w) / 2, top: (innerHeight - h) / 2 });
      else if (r.left < innerWidth / 2) setPos({ left: r.right + GAP, top: clamp(r.top - PAD, innerHeight - h) });
      else setPos({ left: clamp(r.right - w, innerWidth - w), top: r.bottom + GAP });
    };
    place();
    addEventListener('resize', place);
    return () => removeEventListener('resize', place);
  }, [step]);

  return (
    <>
      <div className="tour-veil" data-plain={!hole} aria-hidden />
      {hole && <div className="tour-hole" aria-hidden style={{ left: hole.left - PAD, top: hole.top - PAD, width: hole.width + PAD * 2, height: hole.height + PAD * 2 }} />}
      <Dialog.Content ref={card} className="tour-card" data-testid="tour" data-step={step.id} style={pos ?? { visibility: 'hidden' }} onInteractOutside={(e) => e.preventDefault()}
        onOpenAutoFocus={(e) => { e.preventDefault(); card.current?.querySelector<HTMLElement>('[data-testid="tour-next"]')?.focus(); }}>
        <Dialog.Title>{t(`tour.${step.id}` as MessageKey)}</Dialog.Title>
        <Dialog.Description>{t(`tour.${step.id}.text` as MessageKey)}</Dialog.Description>
        <div className="tour-foot">
          <span className="flex-1 text-xs text-muted">{t('tour.step', { n: i + 1, total: steps.length })}</span>
          {i === 0 ? <button type="button" className="btn btn-ghost" data-testid="tour-skip" onClick={onClose}>{t('tour.skip')}</button>
            : <button type="button" className="btn btn-ghost" onClick={() => setI(i - 1)}>{t('tour.back')}</button>}
          <button type="button" className="btn btn-primary" data-testid="tour-next" onClick={() => (last ? onClose() : setI(i + 1))}>{t(last ? 'tour.done' : 'tour.next')}</button>
        </div>
      </Dialog.Content>
    </>
  );
}
