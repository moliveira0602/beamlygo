import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@beamly/ui/fonts.css';
import { detectLocale, translate, type MessageKey } from '@beamly/i18n';
import { formatClock, liveTimerReading } from '@beamly/core';
import type { LiveState, PublicSlide, ServerMessage, Slide, TimerDto } from '@beamly/protocol';
import { connect, SlideStage, useNow, type Command, type ConnStatus, type Connection } from '@beamly/ui';
import { ChevronLeft, ChevronRight, Eye, EyeOff, Pause, Play, RotateCcw, Undo2, type LucideIcon } from 'lucide-react';

/** Ícone da interface: traço fino consistente, alinhado com o texto. */
function Ic({ icon: I, size = 20 }: { icon: LucideIcon; size?: number }) { return <I size={size} strokeWidth={1.9} aria-hidden className="ic" />; }

const locale = detectLocale(navigator.languages ?? [navigator.language]);
const t = (k: MessageKey, v?: Record<string, string | number>) => translate(locale, k, v);
const mediaUrl = (h: string) => `/media/${h}`;
const buzz = (ms = 15) => { try { navigator.vibrate?.(ms); } catch { /* iOS não suporta */ } };

type Phase = 'checking' | 'pair' | 'ready';

async function redeem(code: string): Promise<boolean> {
  const r = await fetch('/api/pair/redeem', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) }).catch(() => null);
  return !!r?.ok;
}

function Pair({ onDone, reason }: { onDone(): void; reason: MessageKey | null }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (c: string) => {
    setBusy(true); setError(false);
    if (await redeem(c)) onDone(); else { setError(true); setBusy(false); }
  };
  return (
    <div className="app"><div className="center">
      <h2>{t('rc.pairTitle')}</h2>
      <p className="muted">{t('rc.pairHint')}</p>
      {reason && <div className="banner">{t(reason)}</div>}
      <input inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} placeholder="0000000" onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 7))} />
      {error && <div className="err">{t('rc.pairError')}</div>}
      <button className="primary" disabled={code.length !== 7 || busy} onClick={() => void submit(code)}>{t('rc.pairBtn')}</button>
    </div></div>
  );
}

function Remote({ onLost }: { onLost(reason: MessageKey): void }) {
  const [status, setStatus] = useState<ConnStatus>('connecting');
  const [state, setState] = useState<LiveState | null>(null);
  const [liveSlide, setLive] = useState<PublicSlide | null>(null);
  const [previewSlide, setPreview] = useState<Slide | null>(null);
  const [slides, setSlides] = useState<Slide[]>([]);
  const [tab, setTab] = useState<'control' | 'order' | 'timers'>('control');
  const [timers, setTimers] = useState<{ list: TimerDto[]; at: number }>({ list: [], at: 0 });
  const now = useNow(250, timers.list.some((x) => x.running));
  const [toast, setToast] = useState<string | null>(null);
  const [rtt, setRtt] = useState<number | null>(null);
  const conn = useRef<Connection | null>(null);
  const serviceId = state?.serviceId ?? null;

  const flash = (m: string) => { setToast(m); setTimeout(() => setToast((x) => (x === m ? null : x)), 1800); };
  const loadSlides = useCallback(async (id: string) => {
    const r = await fetch(`/api/services/${id}/slides`).catch(() => null);
    if (r?.ok) setSlides((await r.json()) as Slide[]);
  }, []);

  useEffect(() => {
    conn.current = connect({
      onStatus: setStatus,
      onMessage: (m: ServerMessage) => {
        if (m.type === 'state') { setState(m.state); setLive(m.liveSlide); setPreview(m.previewSlide); }
        else if (m.type === 'timers') setTimers({ list: m.timers, at: Date.now() });
        else if (m.type === 'changed' && (m.what === 'slides' || m.what === 'services')) setServiceTick((x) => x + 1);
        else if (m.type === 'nack' && (m.code === 'end_of_service' || m.code === 'start_of_service')) { buzz(40); flash(t(m.code === 'end_of_service' ? 'rc.end' : 'rc.start')); }
        else if (m.type === 'nack' && m.code === 'rate_limited') flash('…');
      },
    });
    return () => conn.current?.close();
  }, []);
  const [serviceTick, setServiceTick] = useState(0);
  useEffect(() => { if (serviceId) void loadSlides(serviceId); else setSlides([]); }, [serviceId, serviceTick, loadSlides]);

  // Ligação perdida: distinguir "sessão revogada/expirada" de "rede em baixo".
  useEffect(() => {
    if (status !== 'closed') return;
    const timer = setTimeout(async () => {
      const r = await fetch('/api/me').catch(() => null);
      if (r && r.status === 401) onLost('rc.expired');
    }, 1500);
    return () => clearTimeout(timer);
  }, [status, onLost]);

  // Latência real (HTTP) e ecrã sempre ligado durante o culto.
  useEffect(() => {
    const ping = async () => { const t0 = performance.now(); const r = await fetch('/healthz', { cache: 'no-store' }).catch(() => null); setRtt(r?.ok ? Math.round(performance.now() - t0) : null); };
    void ping(); const id = setInterval(ping, 5000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const acquire = () => { void navigator.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => {}); };
    acquire();
    const vis = () => document.visibilityState === 'visible' && acquire();
    document.addEventListener('visibilitychange', vis);
    return () => { document.removeEventListener('visibilitychange', vis); void lock?.release(); };
  }, []);

  const online = status === 'open';
  const send = (cmd: Command) => { if (!online) return; buzz(); conn.current?.send(cmd); };

  // Swipe no monitor: esquerda = seguinte, direita = anterior.
  const touchX = useRef<number | null>(null);
  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchX.current === null) return;
    const dx = e.changedTouches[0]!.clientX - touchX.current; touchX.current = null;
    if (dx < -50) send({ type: 'live.next' }); else if (dx > 50) send({ type: 'live.prev' });
  };

  const lastTap = useRef<{ id: string; at: number } | null>(null);
  const tapSlide = (id: string) => {
    const now = Date.now();
    if (lastTap.current?.id === id && now - lastTap.current.at < 350) { send({ type: 'live.goto', slideId: id }); lastTap.current = null; }
    else { send({ type: 'preview.select', slideId: id }); lastTap.current = { id, at: now }; }
  };

  const liveRef = state?.live?.slideId; const prevRef = state?.preview?.slideId;
  const preview = useMemo(() => (previewSlide ? { id: previewSlide.id, rev: previewSlide.rev, content: previewSlide.content } : null), [previewSlide]);

  return (
    <div className="app">
      <div className="bar">
        <span className={`dot ${online ? '' : 'off'}`} />
        <span>{online ? t('rc.connected') : t('rc.reconnecting')}</span>
        <span className="grow" />
        {rtt !== null && online && <span>{rtt} ms</span>}
        <button style={{ padding: '4px 10px', fontSize: 12 }} onClick={async () => { await fetch('/api/logout', { method: 'POST' }); onLost('rc.revoked'); }}>{t('rc.forget')}</button>
      </div>
      {!online && <div className="banner" style={{ margin: 14 }}><strong>{t('rc.offline')}</strong><br />{t('rc.offlineHelp')}</div>}
      {state?.overlay && (
        <div className="extra" role="status" data-testid="extra-bar">
          <div className="extra-t"><strong><span className="live-dot" /> {t('qb.extraBar')}</strong><span>{state.overlay.content.title}</span></div>
          <button className="extra-back" disabled={!online} onClick={() => send({ type: 'overlay.clear' })} data-testid="extra-back"><Ic icon={Undo2} /> {t('qb.back')}</button>
        </div>
      )}
      <div className="tabs">
        <button className={tab === 'control' ? 'on' : ''} onClick={() => setTab('control')}>{t('rc.control')}</button>
        <button className={tab === 'order' ? 'on' : ''} onClick={() => setTab('order')}>{t('rc.order')}</button>
        <button className={tab === 'timers' ? 'on' : ''} onClick={() => setTab('timers')} data-testid="rc-tab-timers">{t('tm.tab')}</button>
      </div>

      {tab === 'timers' ? (
        <div className="screen" data-testid="rc-timers">
          {timers.list.length === 0 && <div className="center muted">{t('tm.empty')}</div>}
          {timers.list.map((x) => {
            const r = liveTimerReading(x, timers.at, now);
            const over = x.mode === 'down' && r.overrun;
            return (
              <div key={x.id} className={`tmr ${over ? 'over' : ''}`} data-testid="rc-timer">
                <div className="tmr-h"><strong>{x.label}</strong>{x.projected && <span className="muted"> · {t('tm.projected')}</span>}</div>
                <div className="tmr-c" data-testid="rc-timer-clock">{over ? `+${formatClock(-r.seconds)}` : formatClock(Math.max(0, r.seconds))}</div>
                <div className="row">
                  {x.running
                    ? <button className="mid" disabled={!online} onClick={() => send({ type: 'timer.pause', id: x.id })} data-testid="rc-timer-pause"><Ic icon={Pause} /> {t('tm.pause')}</button>
                    : <button className="mid take" disabled={!online} onClick={() => send({ type: 'timer.start', id: x.id })} data-testid="rc-timer-start"><Ic icon={Play} /> {t('tm.start')}</button>}
                  <button className="mid" disabled={!online} aria-label={t('tm.reset')} title={t('tm.reset')} onClick={() => send({ type: 'timer.reset', id: x.id })}><Ic icon={RotateCcw} /></button>
                </div>
              </div>
            );
          })}
        </div>
      ) : !serviceId ? <div className="screen"><div className="center muted">{t('rc.notLoaded')}</div></div> : tab === 'control' ? (
        <div className="screen">
          <div className="mon" onTouchStart={(e) => { touchX.current = e.touches[0]!.clientX; }} onTouchEnd={onTouchEnd}>
            <span className="tag">{state?.blank ? 'BLACK' : t('rc.live')}</span>
            <SlideStage slide={liveSlide} blank={state?.blank} mediaUrl={mediaUrl} style={{ width: '100%' }} />
          </div>
          <div className="mon prev" style={{ opacity: 0.9 }}>
            <span className="tag prev">{t('rc.preview')}</span>
            <SlideStage slide={preview} mediaUrl={mediaUrl} style={{ width: '100%' }} />
          </div>
          <div className="row">
            <button className="big" disabled={!online} onClick={() => send({ type: 'live.prev' })}><Ic icon={ChevronLeft} size={26} /> {t('rc.prev')}</button>
            <button className="big next" disabled={!online} onClick={() => send({ type: 'live.next' })} data-testid="rc-next">{t('rc.next')} <Ic icon={ChevronRight} size={26} /></button>
          </div>
          <div className="row">
            <button className={`mid ${state?.blank ? 'on' : ''}`} disabled={!online} onClick={() => send({ type: 'live.blank' })}><Ic icon={state?.blank ? Eye : EyeOff} /> {state?.blank ? t('rc.show') : t('rc.blank')}</button>
            <button className="mid take" disabled={!online || !state?.preview} onClick={() => send({ type: 'live.take' })}>{t('rc.take')}</button>
          </div>
        </div>
      ) : (
        <div className="screen">
          <div className="muted">{t('rc.tapHint')}</div>
          <ol className="list">
            {slides.map((s, i) => (
              <li key={s.id} className={`item ${s.id === liveRef ? 'live' : s.id === prevRef ? 'prev' : ''}`} onClick={() => tapSlide(s.id)}>
                <span className="n">{i + 1}</span><span className="t">{s.content.text}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function App() {
  const [phase, setPhase] = useState<Phase>('checking');
  const [reason, setReason] = useState<MessageKey | null>(null);

  const check = useCallback(async () => {
    // O QR leva o código no fragmento (#1234567): nunca vai para logs do servidor nem para Referer.
    const m = /^#(\d{7})$/.exec(location.hash);
    if (m) {
      history.replaceState(null, '', location.pathname);
      if (await redeem(m[1]!)) return setPhase('ready');
    }
    const r = await fetch('/api/me').catch(() => null);
    if (r?.ok) setPhase('ready'); else setPhase('pair');
  }, []);
  useEffect(() => { void check(); }, [check]);

  if (phase === 'checking') return <div className="app"><div className="center muted">…</div></div>;
  if (phase === 'pair') return <Pair reason={reason} onDone={() => { setReason(null); setPhase('ready'); }} />;
  return <Remote onLost={(r) => { setReason(r); setPhase('pair'); }} />;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
