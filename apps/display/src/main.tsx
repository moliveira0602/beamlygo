import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { LiveState, PublicSlide, ServerMessage } from '@beamly/protocol';
import { connect, SlideStage } from '@beamly/ui';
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

function App() {
  const [state, setState] = useState<LiveState | null>(null);
  const [slide, setSlide] = useState<PublicSlide | null>(null);

  useEffect(() => {
    // O Display nunca mostra erros técnicos: se perder a ligação, mantém o último conteúdo.
    const c = connect({
      onMessage(msg: ServerMessage) {
        if (msg.type === 'state') { setState(msg.state); setSlide(msg.liveSlide); }
      },
    });
    return () => c.close();
  }, []);

  if (test) return <TestPattern />;
  return <SlideStage slide={slide} blank={!state || state.blank} marginPct={margin} mediaUrl={mediaUrl} style={{ width: '100vw', height: '100vh', aspectRatio: 'auto' }} />;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
