import { FileUp, Monitor, Plus, SlidersHorizontal, UserRound } from 'lucide-react';
import { useStore, useT, type Mode } from '../store';
import { AudienceCards } from './Audience';
import { Ic } from '../ui';

/** Escolha do modo de operação (também usada na barra lateral). */
export function ModeCards() {
  const t = useT();
  const mode = useStore((s) => s.mode);
  const setMode = useStore((s) => s.setMode);
  const opts: { id: Mode; icon: typeof UserRound }[] = [{ id: 'volunteer', icon: UserRound }, { id: 'operator', icon: SlidersHorizontal }];
  return (
    <div className="mode-cards" role="radiogroup" aria-label={t('onb.who')}>
      {opts.map(({ id, icon }) => (
        <button key={id} type="button" role="radio" aria-checked={mode === id} data-testid={`mode-card-${id}`} className="mode-card" onClick={() => setMode(id)}>
          <span className="mode-card-title"><Ic icon={icon} /> {t(`mode.${id}`)}</span>
          <span className="mode-card-text">{t(`mode.${id}.text`)}</span>
        </button>
      ))}
    </div>
  );
}

/** Primeira utilização: três passos até ao primeiro culto pronto a projetar. */
export function GettingStarted({ onCreate, onImport }: { onCreate(): void; onImport(): void }) {
  const t = useT();
  const setView = useStore((s) => s.setView);
  return (
    <div className="onb" data-testid="getting-started">
      <header>
        <h2>{t('onb.title')}</h2>
        <p className="onb-lead">{t('onb.lead')}</p>
      </header>
      <section>
        <h3>{t('aud.title')}</h3>
        <AudienceCards />
      </section>
      <ol className="onb-steps">
        <li>
          <div><strong>{t('onb.s1')}</strong><p>{t('onb.s1.text')}</p></div>
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary" data-testid="onb-create" onClick={onCreate}><Ic icon={Plus} /> {t('onb.s1.cta')}</button>
            <button className="btn" data-testid="onb-import" onClick={onImport}><Ic icon={FileUp} /> {t('prog.open')}</button>
          </div>
        </li>
        <li>
          <div><strong>{t('onb.s2')}</strong><p>{t('onb.s2.text')}</p></div>
        </li>
        <li>
          <div><strong>{t('onb.s3')}</strong><p>{t('onb.s3.text')}</p></div>
          <button className="btn" onClick={() => setView('devices')}><Ic icon={Monitor} /> {t('onb.s3.cta')}</button>
        </li>
      </ol>
      <section>
        <h3>{t('onb.who')}</h3>
        <ModeCards />
      </section>
    </div>
  );
}
