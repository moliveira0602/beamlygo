import { StrictMode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@beamly/ui/fonts.css';
import { chordLines, formatClock, liveTimerReading, parseStageLayout, STAGE_LAYOUTS, stageClock, type StageLayoutId } from '@beamly/core';
import { detectLocale, translate, type MessageKey } from '@beamly/i18n';
import type { ServerMessage, StageView, TimerDto } from '@beamly/protocol';
import { fitFontSize } from '@beamly/rendering';
import { connect, type ConnStatus, type Connection } from '@beamly/ui';

const locale = detectLocale(navigator.languages ?? [navigator.language]);
const t = (k: MessageKey, v?: Record<string, string | number>) => translate(locale, k, v);

const LAYOUT_KEY = 'beamly.stage.layout';
/** O layout vem do QR (`?layout=`) e fica guardado para o ecrã inicial/PWA; nunca muda por toque acidental. */
function resolveLayout(): StageLayoutId {
  const q = new URLSearchParams(location.search).get('layout');
  let saved: string | null = null;
  try { saved = localStorage.getItem(LAYOUT_KEY); } catch { /* modo privado */ }
  const id = parseStageLayout(q ?? saved);
  if (q) { try { localStorage.setItem(LAYOUT_KEY, id); } catch { /* ignora */ } }
  return id;
}

async function redeem(code: string): Promise<boolean> {
  const r = await fetch('/api/pair/redeem', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) }).catch(() => null);
  return !!r?.ok;
}

/** Texto que ocupa o máximo possível da caixa sem transbordar (mesma pesquisa binária do Display). */
function FitText({ text, max, min = 18, className }: { text: string; max: number; min?: number; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const txt = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const b = box.current, el = txt.current;
    if (!b || !el) return;
    const run = () => {
      const fits = (px: number) => { el.style.fontSize = `${px}px`; return el.scrollHeight <= b.clientHeight && el.scrollWidth <= b.clientWidth; };
      el.style.fontSize = `${fitFontSize(fits, min, max).size}px`;
    };
    run();
    const ro = new ResizeObserver(run);
    ro.observe(b);
    return () => ro.disconnect();
  }, [text, max, min]);
  return <div ref={box} className={`fit ${className ?? ''}`}><div ref={txt} className="fit-text">{text}</div></div>;
}

/** Letra com os acordes por cima; o tamanho ajusta-se para caber tudo. */
function ChordChart({ chords, max, min = 14, className }: { chords: string; max: number; min?: number; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const b = box.current, el = chart.current;
    if (!b || !el) return;
    const run = () => {
      const fits = (px: number) => { el.style.fontSize = `${px}px`; return el.scrollHeight <= b.clientHeight && el.scrollWidth <= b.clientWidth; };
      el.style.fontSize = `${fitFontSize(fits, min, max).size}px`;
    };
    run();
    const ro = new ResizeObserver(run);
    ro.observe(b);
    return () => ro.disconnect();
  }, [chords, max, min]);
  return (
    <div ref={box} className={`fit ${className ?? ''}`}>
      <div ref={chart} className="chart" data-testid="stage-chords">
        {chordLines(chords).map((line, i) => (
          <div key={i} className="chart-line">
            {line.map((s, j) => <span key={j} className="seg"><b>{s.chord ?? '\u00a0'}</b><span>{s.text || '\u00a0'}</span></span>)}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Vira a página do esboço (só o palco do pastor o usa). */
const turn = (delta: 1 | -1) => void fetch('/api/outline/step', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ delta }) }).catch(() => undefined);

function Pair({ onDone, reason }: { onDone(): void; reason: MessageKey | null }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setError(false);
    if (await redeem(code)) onDone(); else { setError(true); setBusy(false); }
  };
  return (
    <div className="app"><div className="center">
      <h2>{t('stage.app.pairTitle')}</h2>
      <p className="muted">{t('stage.app.pairHint')}</p>
      {reason && <div className="banner">{t(reason)}</div>}
      <input inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} placeholder="0000000" onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 7))} />
      {error && <div className="err">{t('rc.pairError')}</div>}
      <button className="primary" disabled={code.length !== 7 || busy} onClick={() => void submit()}>{t('rc.pairBtn')}</button>
    </div></div>
  );
}

/** Mantém o ecrã do tablet ligado. Só existe em contextos seguros (https/localhost); em HTTP de rede local é ignorado. */
function useWakeLock() {
  useEffect(() => {
    let lock: { release(): Promise<void> } | null = null;
    const acquire = async () => { try { lock = await (navigator as any).wakeLock?.request('screen'); } catch { /* sem suporte */ } };
    void acquire();
    const vis = () => { if (document.visibilityState === 'visible') void acquire(); };
    document.addEventListener('visibilitychange', vis);
    return () => { document.removeEventListener('visibilitychange', vis); void lock?.release(); };
  }, []);
}

function Stage({ layoutId, onLayout, onLost }: { layoutId: StageLayoutId; onLayout(id: StageLayoutId): void; onLost(reason: MessageKey): void }) {
  const layoutRef = useRef(layoutId);
  layoutRef.current = layoutId;
  const L = STAGE_LAYOUTS[layoutId];
  const [view, setView] = useState<StageView | null>(null);
  const [receivedAt, setReceivedAt] = useState(0);
  const [timers, setTimers] = useState<{ list: TimerDto[]; at: number }>({ list: [], at: 0 });
  const [status, setStatus] = useState<ConnStatus>('connecting');
  const [now, setNow] = useState(Date.now());
  const conn = useRef<Connection | null>(null);
  useWakeLock();

  useEffect(() => {
    conn.current = connect({
      onStatus: setStatus,
      query: () => `?layout=${layoutRef.current}`,
      onMessage: (m: ServerMessage) => {
        if (m.type === 'stage') { setView(m.view); setReceivedAt(Date.now()); }
        else if (m.type === 'timers') setTimers({ list: m.timers, at: Date.now() });
        else if (m.type === 'layout') onLayout(parseStageLayout(m.layout));
      },
    });
    return () => conn.current?.close();
  }, []);

  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);

  // Ligação perdida: "rede em baixo" (continua a tentar) vs "emparelhamento revogado/expirado" (volta ao emparelhamento).
  useEffect(() => {
    if (status !== 'closed') return;
    const timer = setTimeout(async () => {
      const r = await fetch('/api/me').catch(() => null);
      if (r && r.status === 401) onLost('rc.expired');
    }, 4000);
    return () => clearTimeout(timer);
  }, [status, onLost]);

  const clock = view && view.moment
    ? stageClock({ serverTime: view.serverTime, receivedAtMs: receivedAt, nowMs: now, startedAt: view.moment.startedAt, plannedSeconds: view.moment.plannedSeconds })
    : null;
  const wall = new Date(now).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const endOfService = !!view?.current && !view.next;
  const outline = layoutId === 'pastor' ? view?.outline ?? null : null;
  const chart = layoutId === 'musician' || layoutId === 'worship';

  useEffect(() => {
    if (!outline) return;
    const key = (e: KeyboardEvent) => {
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); turn(1); }
      else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); turn(-1); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [!!outline]);

  return (
    <div className={`app layout-${layoutId}`} data-testid="stage" data-layout={layoutId}>
      <header className="bar">
        <span className={`dot ${status === 'open' ? '' : 'off'}`} aria-label={status} />
        {L.showMoment && view?.moment ? (
          <div className="moment" data-testid="stage-moment">
            <strong>{view.moment.title}</strong>
            {view.moment.responsible && <span className="muted"> · {view.moment.responsible}</span>}
          </div>
        ) : <div className="moment" />}
        <div className="grow" />
        {view?.blank && <span className="tag-blank" data-testid="stage-blank">{t('stage.app.blank')}</span>}
        {L.showTimer && view?.moment && clock && (
          <div className={`timer ${clock.overrun ? 'over' : clock.remaining !== null && clock.remaining <= 60 ? 'low' : ''}`} data-testid="stage-timer">
            {clock.elapsed === null ? <span className="muted">{t('stage.app.unknownTime')}</span>
              : clock.remaining === null ? <><small>{t('stage.app.elapsed')}</small> {formatClock(clock.elapsed)}</>
              : clock.overrun ? <><small>{t('stage.app.over')}</small> {formatClock(-clock.remaining)}</>
              : <><small>{t('stage.app.remaining')}</small> {formatClock(clock.remaining)}</>}
          </div>
        )}
        {L.showTimer && timers.list.filter((x) => x.running || x.elapsedMs > 0).slice(0, 3).map((x) => {
          const r = liveTimerReading(x, timers.at, now);
          const over = x.mode === 'down' && r.overrun;
          return (
            <div key={x.id} className={`tm ${over ? 'over' : r.done && x.mode === 'down' ? 'low' : ''} ${x.running ? '' : 'paused'}`} data-testid="stage-free-timer">
              <small>{x.label}</small> <b>{over ? `+${formatClock(-r.seconds)}` : formatClock(Math.max(0, r.seconds))}</b>
            </div>
          );
        })}
        {L.showClock && <div className="wall" data-testid="stage-clock">{wall}</div>}
      </header>

      {status !== 'open' && <div className="offline" role="status">{t('stage.app.offline')}</div>}

      {view?.message && (
        <div className="message" key={view.message.id} role="alert" data-testid="stage-message">
          <FitText text={view.message.text} max={96} min={28} />
        </div>
      )}

      {layoutId === 'clock' ? (
        <main className="main clock" data-testid="stage-bigclock">
          <div className="big">{wall}</div>
          {view?.moment && clock && clock.remaining !== null && <div className={`big count ${clock.overrun ? 'over' : clock.remaining <= 60 ? 'low' : ''}`}>{clock.overrun ? `+${formatClock(-clock.remaining)}` : formatClock(clock.remaining)}</div>}
          {timers.list.filter((x) => x.running || x.elapsedMs > 0).slice(0, 2).map((x) => {
            const r = liveTimerReading(x, timers.at, now);
            return <div key={x.id} className={`big count ${x.mode === 'down' && r.overrun ? 'over' : ''}`}><small>{x.label}</small> {formatClock(Math.max(0, r.seconds))}</div>;
          })}
        </main>
      ) : outline ? (
        <>
          <main className="main outline" style={{ flex: 0.74 }} data-testid="stage-outline">
            <div className="label">{t('stage.app.page', { n: outline.page + 1, total: outline.total })}</div>
            <FitText text={outline.text} max={76} min={20} className="current" />
            <button type="button" className="tap left" aria-label={t('outline.prev')} onClick={() => turn(-1)} />
            <button type="button" className="tap right" aria-label={t('outline.next')} onClick={() => turn(1)} data-testid="stage-outline-next" />
          </main>
          <footer className="foot" style={{ flex: 0.26 }}>
            <section className="next">
              <div className="label">{t('stage.app.next')}</div>
              {outline.next ? <FitText text={outline.next} max={40} min={12} /> : null}
            </section>
            <section className="next">
              <div className="label">{t('stage.app.onScreen')}</div>
              {view?.current ? <FitText text={view.current.text || view.current.title} max={40} min={12} /> : <div className="muted">—</div>}
            </section>
          </footer>
        </>
      ) : (
        <>
          <main className="main" style={{ flex: L.currentShare }}>
            {view?.current ? (
              <>
                {(view.current.groupLabel || view.current.reference) && <div className="label">{[view.current.groupLabel, view.current.reference, chart && view.current.key ? t('stage.app.key', { key: view.current.key }) : null].filter(Boolean).join(' · ')}</div>}
                {chart && view.current.chords ? <ChordChart chords={view.current.chords} max={120} /> : <FitText text={view.current.text || view.current.title} max={190} className="current" />}
              </>
            ) : <div className="waiting" data-testid="stage-waiting">{t('stage.app.waiting')}</div>}
          </main>

          {(L.showNext || L.showNote || L.showNextMoment) && (
            <footer className="foot" style={{ flex: 1 - L.currentShare }}>
              {L.showNext && (
                <section className="next" data-testid="stage-next">
                  <div className="label">{t('stage.app.next')}</div>
                  {view?.next ? (chart && view.next.chords ? <ChordChart chords={view.next.chords} max={60} min={10} /> : <FitText text={view.next.text || view.next.title} max={72} min={14} />) : view?.current ? <div className="muted">{endOfService ? t('stage.app.endOfService') : ''}</div> : null}
                </section>
              )}
              {(L.showNote && view?.note) || (L.showNextMoment && view?.nextMoment) ? (
                <section className="side">
                  {L.showNote && view?.note && <div className="note" data-testid="stage-note">{view.note}</div>}
                  {L.showNextMoment && view?.nextMoment && <div className="nextmoment"><span className="label">{t('stage.app.nextMoment')}</span> <strong>{view.nextMoment.title}</strong></div>}
                </section>
              ) : null}
            </footer>
          )}
        </>
      )}
    </div>
  );
}

function App() {
  const [layoutId, setLayoutId] = useState<StageLayoutId>(resolveLayout);
  // mandado pela Central: fica no endereço e guardado, para sobreviver a recarregar
  const changeLayout = useCallback((id: StageLayoutId) => {
    history.replaceState(null, '', `?layout=${id}`);
    try { localStorage.setItem(LAYOUT_KEY, id); } catch { /* modo privado */ }
    setLayoutId(id);
  }, []);
  const [phase, setPhase] = useState<'checking' | 'pair' | 'ready'>('checking');
  const [reason, setReason] = useState<MessageKey | null>(null);
  const check = useCallback(async () => {
    // O QR leva o código no fragmento (#1234567): nunca vai para logs do servidor nem para Referer.
    const m = /^#(\d{7})$/.exec(location.hash);
    if (m) {
      history.replaceState(null, '', location.pathname);
      if (await redeem(m[1]!)) return setPhase('ready');
    }
    const r = await fetch('/api/me').catch(() => null);
    setPhase(r?.ok ? 'ready' : 'pair');
  }, []);
  useEffect(() => { void check(); }, [check]);

  if (phase === 'checking') return <div className="app"><div className="center muted">…</div></div>;
  if (phase === 'pair') return <Pair reason={reason} onDone={() => { setReason(null); setPhase('ready'); }} />;
  return <Stage layoutId={layoutId} onLayout={changeLayout} onLost={(r) => { setReason(r); setPhase('pair'); }} />;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
