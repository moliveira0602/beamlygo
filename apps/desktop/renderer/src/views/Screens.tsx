import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Monitor, ScanEye } from 'lucide-react';
import { outlinePages, STAGE_LAYOUT_IDS } from '@beamly/core';
import { api, type StageScreen } from '../api';
import type { OutputInfo, ScreenRole } from '../bridge';
import { useStore, useT } from '../store';
import { Ic } from '../ui';

const ROLES: ScreenRole[] = ['public', 'pastor', 'band', 'timer', 'off'];

/** Central multimédia: cada monitor ligado, o que mostra, e ligar/desligar tudo. */
export function ScreensCard() {
  const t = useT();
  const [outs, setOuts] = useState<OutputInfo[]>([]);
  const bridge = window.beamly;
  const load = () => bridge?.outputs.list().then(setOuts);
  useEffect(() => { void load(); return bridge?.outputs.onChange(() => void load()); }, []);
  // miniaturas: só enquanto a Central está visível e há alguma janela aberta
  const anyOpen = outs.some((o) => o.open);
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  useEffect(() => {
    if (!bridge || !anyOpen) { setThumbs({}); return; }
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const next = await bridge.outputs.thumbnails().catch(() => ({}));
      if (stop) return;
      setThumbs(next);
      timer = setTimeout(tick, 1500);
    };
    void tick();
    return () => { stop = true; clearTimeout(timer); };
  }, [anyOpen]);
  if (!bridge) return null;
  return (
    <section className="page-card page-span" data-testid="screens-card">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="m-0 mr-auto">{t('screens.title')}</h3>
        <button type="button" className="btn" onClick={() => void bridge.outputs.identify()}><Ic icon={ScanEye} /> {t('screens.identify')}</button>
        <button type="button" className="btn btn-primary" data-testid="screens-open-all" onClick={() => void bridge.outputs.openAll()}>{t('screens.openAll')}</button>
        <button type="button" className="btn" data-testid="screens-close-all" disabled={!outs.some((o) => o.open)} onClick={() => void bridge.outputs.stop()}>{t('screens.closeAll')}</button>
      </div>
      <p className="mb-3 mt-0 text-[13px] text-muted">{t('screens.hint')}</p>
      <div className="screens-grid">
        {outs.map((o, i) => (
          <div key={o.id} className="screen-tile" data-open={o.open} data-testid="screen-tile">
            <div className="flex items-center gap-2 font-semibold"><Ic icon={Monitor} /> {i + 1} · {o.label || t('dev.outputName', { id: o.id })} {o.primary && <span className="kbd">{t('dev.primary')}</span>}</div>
            <div className="text-xs text-muted">{o.width}×{o.height}</div>
            <div className="screen-thumb">
              {o.open && thumbs[o.id] ? <img src={thumbs[o.id]} alt={t('screens.live')} data-testid="screen-thumb" /> : <span>{t('screens.closed')}</span>}
            </div>
            <label className="lbl">{t('screens.role')}</label>
            <select value={o.role} data-testid="screen-role" onChange={(e) => void bridge.outputs.assign(o.id, e.target.value as ScreenRole)}>
              {ROLES.map((r) => <option key={r} value={r}>{t(`screens.role.${r}`)}</option>)}
            </select>
            {o.primary && o.role !== 'off' && <div className="mt-1 text-xs text-warn">{t('screens.primaryWarn')}</div>}
            <div className="mt-2 flex gap-2">
              {o.open
                ? <button type="button" className="btn btn-live" onClick={() => void bridge.outputs.close(o.id)}>{t('dev.outputClose')}</button>
                : <button type="button" className="btn btn-primary" data-testid="screen-open" disabled={o.role === 'off'} onClick={() => { void bridge.outputs.assign(o.id, o.role).then(() => bridge.outputs.open(o.id)); }}>{t('dev.outputOpen')}</button>}
              <button type="button" className="btn" onClick={() => void bridge.outputs.test(o.id)}>{t('dev.test')}</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Tablets e computadores emparelhados como ecrã de palco: ver se estão ligados e escolher o que mostram. */
export function NetworkScreensCard() {
  const t = useT();
  const devices = useStore((s) => s.devices); // muda quando um ecrã liga, desliga ou é removido
  const notify = useStore((s) => s.notify);
  const [screens, setScreens] = useState<StageScreen[]>([]);
  useEffect(() => { void api.stageScreens().then(setScreens).catch(() => undefined); }, [devices]);
  return (
    <section className="page-card page-span" data-testid="net-screens-card">
      <h3>{t('screens.net.title')}</h3>
      <p className="mb-3 mt-0 text-[13px] text-muted">{t(screens.length ? 'screens.net.hint' : 'screens.net.empty')}</p>
      <div className="screens-grid">
        {screens.map((s) => (
          <div key={s.id} className="screen-tile" data-open={s.online} data-testid="net-screen">
            <div className="font-semibold">{s.name}</div>
            <div className={`text-xs ${s.online ? 'text-brand' : 'text-muted'}`}>{t(s.online ? 'screens.net.online' : 'screens.net.offline')}</div>
            <label className="lbl">{t('screens.role')}</label>
            <select value={s.layout ?? ''} data-testid="net-screen-layout" onChange={(e) => void api.setStageScreen(s.id, e.target.value).catch(() => notify(t('save.failed')))}>
              {!s.layout && <option value="">—</option>}
              {STAGE_LAYOUT_IDS.map((l) => <option key={l} value={l}>{t(`stage.layout.${l}`)}</option>)}
            </select>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Esboço da pregação: escreve-se aqui; o pastor vê página a página, à parte do que o público vê. */
export function OutlineCard() {
  const t = useT();
  const notify = useStore((s) => s.notify);
  const tick = useStore((s) => s.outlineTick);
  const [text, setText] = useState('');
  const [server, setServer] = useState<{ text: string; page: number; total: number }>({ text: '', page: 0, total: 0 });
  useEffect(() => {
    void api.outline().then((o) => { setServer((prev) => { setText((cur) => (cur === prev.text ? o.text : cur)); return o; }); }).catch(() => undefined);
  }, [tick]);
  const save = () => void api.setOutline(text).then((o) => { setServer(o); notify(t('outline.saved')); }).catch(() => notify(t('save.failed')));
  const pages = outlinePages(server.text);
  return (
    <section className="page-card page-span" data-testid="outline-card">
      <h3>{t('outline.title')}</h3>
      <p className="mb-3 mt-0 text-[13px] text-muted">{t('outline.hint')}</p>
      <textarea rows={8} value={text} placeholder={t('outline.placeholder')} data-testid="outline-text" onChange={(e) => setText(e.target.value)} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-primary" disabled={text === server.text} data-testid="outline-save" onClick={save}>{t('outline.save')}</button>
        {server.total > 0 && (
          <>
            <button type="button" className="btn ml-auto" disabled={server.page === 0} onClick={() => void api.outlineStep(-1)}><Ic icon={ChevronLeft} /> {t('outline.prev')}</button>
            <span className="text-sm" data-testid="outline-page">{t('stage.app.page', { n: server.page + 1, total: server.total })}</span>
            <button type="button" className="btn" disabled={server.page >= server.total - 1} data-testid="outline-next" onClick={() => void api.outlineStep(1)}>{t('outline.next')} <Ic icon={ChevronRight} /></button>
          </>
        )}
      </div>
      {pages[server.page] && <div className="outline-preview">{pages[server.page]}</div>}
    </section>
  );
}
