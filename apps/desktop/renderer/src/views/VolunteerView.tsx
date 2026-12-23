import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, EyeOff, MonitorPlay, Presentation } from 'lucide-react';
import { SlideStage, primaryKeyLabel, type ShortcutAction } from '@beamly/ui';
import { mediaUrl } from '../api';
import { useStore, useT } from '../store';
import { Empty, Ic } from '../ui';

/** O ecrã de projeção está aberto? (o voluntário precisa de saber, sem ir a Dispositivos) */
function useProjectionOpen(): boolean | null {
  const bridge = window.beamly;
  const [open, setOpen] = useState<boolean | null>(null);
  useEffect(() => {
    if (!bridge) return;
    const load = () => void bridge.outputs.list().then((o) => setOpen(o.some((x) => x.open)));
    load();
    return bridge.outputs.onChange(load);
  }, [bridge]);
  return open;
}

/**
 * Modo Voluntário: só o essencial para conduzir o culto: programação, o que está no ecrã, a prévia,
 * anterior/seguinte, mostrar e ecrã preto. Sem edição, sem apagar, sem opções técnicas.
 */
export function VolunteerView() {
  const { live, liveSlide, previewSlide, slides, margin, send, bindings } = useStore();
  const hint = (a: ShortcutAction) => primaryKeyLabel(bindings, a);
  const t = useT();
  const projection = useProjectionOpen();
  const preview = useMemo(() => (previewSlide ? { id: previewSlide.id, rev: previewSlide.rev, content: previewSlide.content } : null), [previewSlide]);

  return (
    <div className="vol" data-testid="volunteer-view">
      <section className="vol-list" aria-label={t('vol.program')}>
        <h3 className="vol-h">{t('vol.program')}</h3>
        {slides.length === 0 ? <Empty>{t('slide.empty')}</Empty> : (
          <ol className="m-0 list-none p-0">
            {slides.map((s, i) => {
              const isLive = live?.live?.slideId === s.id;
              const isPrev = live?.preview?.slideId === s.id;
              return (
                <li key={s.id}>
                  <button type="button" data-testid="vol-slide" className="vol-slide" data-live={isLive} data-preview={isPrev && !isLive}
                    onClick={() => send({ type: 'preview.select', slideId: s.id })} aria-current={isLive ? 'true' : undefined}>
                    <span className="vol-n">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="vol-kind">{t(`slide.kind.${s.content.kind}`)}{s.content.groupLabel ? ` · ${s.content.groupLabel}` : ''}
                        {isLive && <b className="vol-chip" style={{ background: 'var(--color-live)' }}>{t('live.onAir')}</b>}
                        {isPrev && !isLive && <b className="vol-chip" style={{ background: 'var(--color-preview)' }}>{t('live.previewChip')}</b>}
                      </span>
                      <span className="vol-text">{s.content.text}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section className="vol-main">
        {projection === false && (
          <div className="vol-warn" role="status" data-testid="vol-projection-closed">
            <span>{t('vol.projectionClosed')}</span>
            <button className="btn" onClick={() => void window.beamly?.outputs.toggle()}><Ic icon={MonitorPlay} /> {t('proj.open')}</button>
          </div>
        )}
        <div className="vol-screens">
        <div>
          <div className="vol-label" style={{ color: 'var(--color-live)' }}><span className="vol-dot" style={{ background: 'var(--color-live)' }} />{t('vol.live')}{live?.blank ? ` · ${t('live.blanked')}` : ''}</div>
          <SlideStage slide={liveSlide} blank={live?.blank} marginPct={margin} mediaUrl={mediaUrl} style={{ width: '100%', border: '3px solid var(--color-live)', borderRadius: 8 }} />
          {!live?.live && !live?.overlay && <div className="mt-1 text-muted">{t('vol.cleared')}</div>}
        </div>
        <div className="vol-prev">
          <div className="vol-label" style={{ color: 'var(--color-preview)' }}><span className="vol-dot" style={{ background: 'var(--color-preview)' }} />{t('vol.preview')}</div>
          <SlideStage slide={preview} marginPct={margin} mediaUrl={mediaUrl} style={{ width: '100%', border: '2px solid var(--color-preview)', borderRadius: 6 }} />
        </div>
        </div>

        <div className="vol-controls">
          <button className="vol-btn" data-testid="vol-prev" onClick={() => send({ type: 'live.prev' })}><Ic icon={ChevronLeft} size={22} /> {t('vol.prev')}</button>
          <button className="vol-btn vol-btn-main" data-testid="vol-next" onClick={() => send({ type: 'live.next' })}>{t('vol.next')} <Ic icon={ChevronRight} size={22} /><span className="kbd">{hint('next')}</span></button>
          <button className="vol-btn" data-testid="vol-show" disabled={!live?.preview} onClick={() => send({ type: 'live.take' })}><Ic icon={Presentation} size={20} /> {t('vol.show')}<span className="kbd">{hint('take')}</span></button>
          <button className="vol-btn" data-testid="vol-blank" aria-pressed={!!live?.blank} style={{ borderColor: live?.blank ? 'var(--color-warn)' : undefined }} onClick={() => send({ type: 'live.blank' })}>
            <Ic icon={live?.blank ? Eye : EyeOff} size={20} /> {live?.blank ? t('live.unblank') : t('live.blank')}<span className="kbd">{hint('blank')}</span>
          </button>
        </div>
      </section>
    </div>
  );
}
