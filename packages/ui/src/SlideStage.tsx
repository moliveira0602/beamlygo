import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { fitFontSize, safeArea } from '@beamly/rendering';
import type { PublicSlide, SlideContent } from '@beamly/protocol';

export const STAGE_W = 1920;
export const STAGE_H = 1080;
const FADE_MS = 350;
const MIN_FONT = 40;
const MAX_FONT = 150;

interface StageProps {
  slide: PublicSlide | null;
  blank?: boolean;
  /** margem de segurança em % (projetores com overscan) */
  marginPct?: number;
  mediaUrl: (hash: string) => string;
  className?: string;
  style?: CSSProperties;
  onOverflow?: (overflow: boolean) => void;
}

interface LayerData { key: string; content: SlideContent | null }

/** Pré-carrega o fundo antes de o mostrar, para a transição não ter "flash". Nunca bloqueia mais de 1,5 s. */
function preload(url: string | null, kind: 'image' | 'video' | null): Promise<void> {
  if (!url) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => resolve();
    const t = setTimeout(done, 1500);
    if (kind === 'video') {
      const v = document.createElement('video');
      v.preload = 'auto';
      v.oncanplay = () => { clearTimeout(t); done(); };
      v.onerror = () => { clearTimeout(t); done(); };
      v.src = url;
    } else {
      const img = new Image();
      img.onload = () => { clearTimeout(t); done(); };
      img.onerror = () => { clearTimeout(t); done(); };
      img.src = url;
    }
  });
}

function Layer({ data, visible, marginPct, mediaUrl, onOverflow }: {
  data: LayerData; visible: boolean; marginPct: number; mediaUrl: (h: string) => string; onOverflow?: (o: boolean) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [fontSize, setFontSize] = useState(MAX_FONT);
  const c = data.content;
  const area = safeArea(STAGE_W, STAGE_H, marginPct);

  useLayoutEffect(() => {
    const box = boxRef.current; const txt = textRef.current;
    if (!box || !txt || !c) return;
    const fits = (px: number) => {
      txt.style.fontSize = `${px}px`;
      return txt.offsetHeight <= box.clientHeight && txt.scrollWidth <= box.clientWidth;
    };
    const r = fitFontSize(fits, MIN_FONT, MAX_FONT);
    txt.style.fontSize = `${r.size}px`;
    setFontSize(r.size);
    if (visible) onOverflow?.(r.overflow);
  }, [c, marginPct, visible, onOverflow]);

  return (
    <div style={{ position: 'absolute', inset: 0, opacity: visible ? 1 : 0, transition: `opacity ${FADE_MS}ms ease` }}>
      {c?.backgroundMediaId && (c.backgroundKind === 'video'
        ? <video src={mediaUrl(c.backgroundMediaId)} autoPlay loop muted playsInline style={bgStyle} />
        : <div style={{ ...bgStyle, backgroundImage: `url("${mediaUrl(c.backgroundMediaId)}")`, backgroundSize: 'cover', backgroundPosition: 'center' }} />)}
      {c?.backgroundMediaId && <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.45)' }} />}
      {c && (
        <div style={{ position: 'absolute', left: area.x, top: area.y, width: area.w, height: area.h, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
          {c.reference && (
            <div style={{ color: '#f5c451', fontSize: 56, fontWeight: 600, marginBottom: 24, letterSpacing: 0.5 }}>{c.reference}</div>
          )}
          <div ref={boxRef} style={{ flex: 1, minHeight: 0, width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
            <div ref={textRef} style={{ width: '100%', fontSize, fontWeight: 700, lineHeight: 1.3, color: '#fff', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', textShadow: '0 2px 12px rgba(0,0,0,.6)', fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' }}>
              {c.text}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
const bgStyle: CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' };

/**
 * Palco 1920×1080 escalado para o contentor, com crossfade entre duas camadas.
 * Texto como texto (nunca HTML) e media apenas por hash local ⇒ sem XSS/CSS injection.
 */
export function SlideStage({ slide, blank = false, marginPct = 0, mediaUrl, className, style, onOverflow }: StageProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [layers, setLayers] = useState<[LayerData, LayerData]>([{ key: 'a', content: null }, { key: 'b', content: null }]);
  const [front, setFront] = useState(0);
  const seq = useRef(0);

  useLayoutEffect(() => {
    const el = wrap.current; if (!el) return;
    const ro = new ResizeObserver(() => setScale(el.clientWidth / STAGE_W));
    ro.observe(el); setScale(el.clientWidth / STAGE_W);
    return () => ro.disconnect();
  }, []);

  const content = blank ? null : slide?.content ?? null;
  const ident = content ? `${slide!.id}:${slide!.rev}` : 'blank';

  useEffect(() => {
    const mine = ++seq.current;
    const url = content?.backgroundMediaId ? mediaUrl(content.backgroundMediaId) : null;
    void preload(url, content?.backgroundKind ?? null).then(() => {
      if (mine !== seq.current) return; // chegou um estado mais novo
      setLayers((prev) => {
        const back = front === 0 ? 1 : 0;
        const next: [LayerData, LayerData] = [prev[0], prev[1]];
        next[back] = { key: `${ident}:${mine}`, content };
        return next;
      });
      const oldFront = front;
      requestAnimationFrame(() => {
        setFront((f) => (f === 0 ? 1 : 0));
        // Depois do fade, esvazia a camada escondida: não deixa texto antigo no DOM nem um vídeo
        // de fundo a tocar às escuras durante horas (CPU/memória num culto longo).
        window.setTimeout(() => {
          if (mine !== seq.current) return; // chegou um estado mais novo: ele trata da camada
          setLayers((prev) => {
            const next: [LayerData, LayerData] = [prev[0], prev[1]];
            next[oldFront] = { key: `cleared:${mine}`, content: null };
            return next;
          });
        }, FADE_MS + 150);
      });
    });
  }, [ident]);

  return (
    <div ref={wrap} className={className} style={{ position: 'relative', overflow: 'hidden', background: '#000', aspectRatio: '16 / 9', ...style }}>
      <div style={{ position: 'absolute', left: 0, top: 0, width: STAGE_W, height: STAGE_H, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
        {layers.map((l, i) => (
          <Layer key={i} data={l} visible={front === i} marginPct={marginPct} mediaUrl={mediaUrl} onOverflow={onOverflow} />
        ))}
      </div>
    </div>
  );
}
