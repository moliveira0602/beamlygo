import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { formatClock, liveTimerReading } from '@beamly/core';
import type { Brand, LiveState, PublicSlide, ServerMessage, TimerDto } from '@beamly/protocol';
import { connect, SlideStage, useNow } from '@beamly/ui';
import '@beamly/ui/fonts.css';

const params = new URLSearchParams(location.search);
const margin = Math.max(0, Math.min(20, Number(params.get('m') ?? 0) || 0));
const test = params.get('test') === '1';
const mediaUrl = (h: string) => `/media/${h}`;

/** Padrão de teste: grelha, cantos e margem de segurança, para alinhar o projetor. */
function TestPattern() {
  const m = margin / 100;
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#111', color: '#fff', fontFamily: 'system-ui', display: 'grid', placeItems: 'center' }}>
      <div style={{ position: 'absolute', inset: `${m * 100}%`, border: '4px solid #f5c451' }} />
      <div style={{ position: 'absolute', inset: 0, backgroundImage: 'linear-gradient(#fff2 1px,transparent 1px),linear-gradient(90deg,#fff2 1px,transparent 1px)', backgroundSize: '10% 10%' }} />
      <div style={{ fontSize: '4vw', fontWeight: 700 }}>Beamly · {innerWidth}×{innerHeight}</div>
    </div>
  );
}

const LANG = navigator.language.toLowerCase().startsWith('pt') ? 'pt' : navigator.language.toLowerCase().startsWith('es') ? 'es' : 'en';
const EXIT_TEXT = { pt: 'Fechar projeção', en: 'Close projection', es: 'Cerrar proyección' }[LANG];

/**
 * Saída fácil: ao mexer o rato aparece um botão discreto "Fechar projeção (Esc)" que some em 2,5 s.
 * Só fecha a própria janela de projeção (o Display não tem poder de comando; quem fecha é a app).
 * Sem mexer o rato nunca aparece, por isso não surge no ecrã da igreja durante o culto.
 */
function ExitPill() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const move = () => { setShow(true); clearTimeout(t); t = setTimeout(() => setShow(false), 2500); };
    // Esc na janela de projeção fecha-a (a app também o apanha ao nível da janela; aqui é a rede de segurança).
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') location.href = '/display/close'; };
    window.addEventListener('mousemove', move);
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('mousemove', move); window.removeEventListener('keydown', key); clearTimeout(t); };
  }, []);
  return (
    <a href="/display/close" aria-label={EXIT_TEXT}
      style={{ position: 'fixed', top: 18, right: 18, zIndex: 10, padding: '10px 16px', borderRadius: 999, background: 'rgba(20,24,29,.88)', color: '#fff', font: '600 15px system-ui, sans-serif', textDecoration: 'none', border: '1px solid rgba(255,255,255,.25)', opacity: show ? 1 : 0, pointerEvents: show ? 'auto' : 'none', transition: 'opacity .2s' }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden style={{ marginRight: 8, verticalAlign: '-2px' }}><path d="M18 6 6 18M6 6l12 12" /></svg>{EXIT_TEXT} · Esc
    </a>
  );
}

/** Contagem em ecrã inteiro (só o cronómetro que o operador projetou). Nunca passa de 0:00: o público não vê tempo negativo. */
function TimerScreen({ timer, at }: { timer: TimerDto; at: number }) {
  const now = useNow(250, timer.running);
  const r = liveTimerReading(timer, at, now);
  const text = formatClock(Math.max(0, r.seconds));
  return (
    <div data-testid="display-timer" style={{ position: 'fixed', inset: 0, zIndex: 5, background: '#000', color: '#fff', display: 'grid', placeContent: 'center', textAlign: 'center', fontFamily: "'Manrope', 'Inter', system-ui, sans-serif", padding: '4vw' }}>
      <div style={{ fontSize: '4.2vw', fontWeight: 600, letterSpacing: '.02em', opacity: .85, marginBottom: '2vw', overflowWrap: 'anywhere' }}>{timer.label}</div>
      <div data-testid="display-timer-clock" style={{ fontSize: '22vw', lineHeight: 1, fontWeight: 800, fontVariantNumeric: 'tabular-nums', letterSpacing: '-.02em', color: timer.mode === 'down' && r.done ? '#f5c451' : '#fff' }}>{text}</div>
    </div>
  );
}

function App() {
  const [state, setState] = useState<LiveState | null>(null);
  const [slide, setSlide] = useState<PublicSlide | null>(null);
  const [brand, setBrand] = useState<Brand | null>(null);
  const [timer, setTimer] = useState<{ t: TimerDto | null; at: number }>({ t: null, at: 0 });

  useEffect(() => {
    // O Display nunca mostra erros técnicos: se perder a ligação, mantém o último conteúdo.
    const c = connect({
      onMessage(msg: ServerMessage) {
        if (msg.type === 'state') { setState(msg.state); setSlide(msg.liveSlide); setBrand(msg.brand); }
        else if (msg.type === 'timers') setTimer({ t: msg.timers[0] ?? null, at: Date.now() });
      },
    });
    return () => c.close();
  }, []);

  if (test) return <><TestPattern /><ExitPill /></>;
  return (
    <>
      <SlideStage slide={slide} blank={!state || state.blank} marginPct={margin} mediaUrl={mediaUrl} idle logo={brand?.logo ? { hash: brand.logo, onSlides: brand.logoOnSlides } : null} style={{ width: '100vw', height: '100vh', aspectRatio: 'auto' }} />
      {timer.t && state && !state.blank && <TimerScreen timer={timer.t} at={timer.at} />}
      <ExitPill />
    </>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
