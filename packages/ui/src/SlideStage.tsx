import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { FONT_STACKS, fitFontSize, resolveTheme, safeArea } from '@beamly/rendering';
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
  /** logótipo da igreja: num canto dos slides (se `onSlides`) */
  logo?: { hash: string; onSlides: boolean } | null;
  /** este palco é o ecrã público: sem nada no ar mostra o logótipo ao centro (a "tela preta" continua preta) */
  idle?: boolean;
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

/** Respiro do texto (px no palco 1920×1080), além da margem do projetor: com margem 0 o texto não cola na borda. */
const TEXT_PADDING = '110px 96px';

function Layer({ data, visible, marginPct, mediaUrl, onOverflow }: {
  data: LayerData; visible: boolean; marginPct: number; mediaUrl: (h: string) => string; onOverflow?: (o: boolean) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [fontSize, setFontSize] = useState(MAX_FONT);
  const c = data.content;
  const theme = resolveTheme(c?.themeId);
  const [fontsTick, setFontsTick] = useState(0);
  // A medida do texto depende da fonte: quando as fontes embutidas acabam de carregar, mede-se outra vez.
  useEffect(() => { void document.fonts?.ready.then(() => setFontsTick((n) => n + 1)); }, [theme.font]);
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
  }, [c, marginPct, visible, onOverflow, theme, fontsTick]);

  return (
    <div style={{ position: 'absolute', inset: 0, opacity: visible ? 1 : 0, transition: `opacity ${FADE_MS}ms ease`, background: c ? theme.background : 'transparent' }}>
      {c?.backgroundMediaId && (c.backgroundKind === 'video'
        ? <video src={mediaUrl(c.backgroundMediaId)} autoPlay loop muted playsInline style={bgStyle} />
        : <div style={{ ...bgStyle, backgroundImage: `url("${mediaUrl(c.backgroundMediaId)}")`, backgroundSize: 'cover', backgroundPosition: 'center' }} />)}
      {c?.backgroundMediaId && <div style={{ position: 'absolute', inset: 0, background: theme.overlay.color, opacity: theme.overlay.opacity }} />}
      {c && (
        <div style={{ position: 'absolute', left: area.x, top: area.y, width: area.w, height: area.h, boxSizing: 'border-box', padding: TEXT_PADDING, display: 'flex', flexDirection: 'column', alignItems: theme.align === 'left' ? 'flex-start' : 'center', justifyContent: 'center', textAlign: theme.align }}>
          {c.reference && (
            <div style={{ color: theme.refColor, fontSize: 56, fontWeight: 600, marginBottom: 24, letterSpacing: 0.5, fontFamily: FONT_STACKS[theme.font], fontFeatureSettings: 'normal', fontVariantNumeric: 'normal', textTransform: theme.uppercase ? 'uppercase' : 'none' }}>{c.reference}</div>
          )}
          <div ref={boxRef} style={{ flex: 1, minHeight: 0, width: '100%', display: 'flex', alignItems: 'center', justifyContent: theme.align === 'left' ? 'flex-start' : 'center', overflow: 'hidden' }}>
            <div ref={textRef} style={{ width: '100%', fontSize, fontWeight: theme.weight, lineHeight: theme.lineHeight, color: theme.color, whiteSpace: 'pre-wrap', overflowWrap: 'break-word', textShadow: theme.shadow ? '0 2px 12px rgba(0,0,0,.6)' : 'none', textTransform: theme.uppercase ? 'uppercase' : 'none', fontFamily: FONT_STACKS[theme.font], fontFeatureSettings: 'normal', fontVariantNumeric: 'normal' }}>
              {c.text}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
const bgStyle: CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' };

function Logo({ src, corner, marginPct }: { src: string; corner: boolean; marginPct: number }) {
  const area = safeArea(STAGE_W, STAGE_H, marginPct);
  return (
    <div style={{ position: 'absolute', left: area.x, top: area.y, width: area.w, height: area.h, display: 'flex', alignItems: corner ? 'flex-end' : 'center', justifyContent: corner ? 'flex-end' : 'center', pointerEvents: 'none' }}>
      <img src={src} alt="" data-testid={corner ? 'stage-logo-corner' : 'stage-logo-idle'}
        style={corner ? { maxWidth: 240, maxHeight: 90, margin: 32, opacity: 0.85 } : { maxWidth: '60%', maxHeight: '50%' }} />
    </div>
  );
}

/**
 * Palco 1920×1080 escalado para o contentor, com crossfade entre duas camadas.
 * Texto como texto (nunca HTML) e media apenas por hash local ⇒ sem XSS/CSS injection.
 */
export function SlideStage({ slide, blank = false, marginPct = 0, mediaUrl, className, style, onOverflow, logo = null, idle = false }: StageProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [layers, setLayers] = useState<[LayerData, LayerData]>([{ key: 'a', content: null }, { key: 'b', content: null }]);
  const [front, setFront] = useState(0);
  const seq = useRef(0);
  // Camada de destino da última troca. Ref e valor explícito: com duas trocas no mesmo frame, alternar o estado
  // voltava à camada vazia e o ecrã ficava preto.
  const frontRef = useRef(0);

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
      const oldFront = frontRef.current;
      const back = oldFront === 0 ? 1 : 0;
      frontRef.current = back;
      setLayers((prev) => {
        const next: [LayerData, LayerData] = [prev[0], prev[1]];
        next[back] = { key: `${ident}:${mine}`, content };
        return next;
      });
      requestAnimationFrame(() => {
        setFront(frontRef.current);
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
        {logo && !blank && (content ? logo.onSlides : idle) && <Logo src={mediaUrl(logo.hash)} corner={!!content} marginPct={marginPct} />}
      </div>
    </div>
  );
}
