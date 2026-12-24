import { useEffect, useRef, useState } from 'react';
import { Ban, ImagePlus } from 'lucide-react';
import { api, mediaUrl, type MediaRow } from '../api';
import { useStore, useT } from '../store';
import { Ic, Modal } from '../ui';
import { PexelsPanel } from './Pexels';

export const MEDIA_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm';

/** Envia imagens/vídeos para a Multimédia e devolve o primeiro aceite (para o usar logo). */
export function useUpload() {
  const t = useT();
  const { refresh, notify } = useStore();
  return async (files: FileList | readonly File[]) => {
    let first: { hash: string; mime: string } | null = null;
    for (const f of Array.from(files)) {
      try { const m = await api.upload(f); first ??= m; } catch { notify(`${f.name}: ${t('media.unsupported')}`); }
    }
    await refresh('media');
    return first;
  };
}

/** Bloco "Adicionar imagem": abre o seletor de ficheiros do computador. */
export function AddMediaTile({ onAdded, className }: { onAdded(m: { hash: string; mime: string }): void; className: string }) {
  const t = useT();
  const upload = useUpload();
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={className} onClick={() => input.current?.click()} data-testid="bg-add"><Ic icon={ImagePlus} /> <span>{t('bg.add')}</span></button>
      <input ref={input} type="file" hidden accept={MEDIA_ACCEPT} data-testid="bg-file"
        onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ''; void upload(files).then((m) => { if (m) onAdded(m); }); }} />
    </>
  );
}

export function Thumb({ media }: { media: MediaRow }) {
  return media.mime.startsWith('video')
    ? <video src={mediaUrl(media.hash)} muted className="h-full w-full object-cover" />
    : <img src={mediaUrl(media.hash)} alt={media.originalName} className="h-full w-full object-cover" />;
}

type Scope = 'slide' | 'moment' | 'service';

/** Escolher o fundo em dois gestos: onde aplicar e qual a imagem. */
export function BackgroundDialog({ open, onOpenChange, added }: { open: boolean; onOpenChange(o: boolean): void; added: string | null }) {
  const brandLogo = useStore((s) => s.brand?.logo);
  const t = useT();
  const { media, slides, live, serviceId, moments, refresh, notify } = useStore();
  const upload = useUpload();
  const slide = slides.find((s) => s.id === live?.preview?.slideId) ?? slides[0];
  const moment = moments.find((m) => m.id === slide?.momentId);
  const [scope, setScope] = useState<Scope>('service');
  const [over, setOver] = useState(false);
  useEffect(() => { if (open) setScope((moment ? 'moment' : 'service')); }, [open]);

  const apply = async (mediaId: string | null) => {
    if (!serviceId || !slide) return;
    const ids = scope === 'slide' ? [slide.id] : slides.filter((s) => scope === 'service' || s.momentId === slide.momentId).map((s) => s.id);
    try {
      const { updated } = await api.setBackground(serviceId, mediaId, ids);
      await refresh('slides');
      onOpenChange(false);
      notify(t('bg.applied', { n: updated }));
    } catch { notify(t('save.failed')); }
  };
  const scopes: Array<{ id: Scope; label: string }> = [
    { id: 'slide', label: t('bg.scope.slide') },
    ...(moment ? [{ id: 'moment' as const, label: t('bg.scope.moment', { name: moment.title }) }] : []),
    { id: 'service', label: t('bg.scope.service') },
  ];

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t('bg.title')} width={880}>
      <div data-testid="bg-dialog" className="bg-drop" data-over={over}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); void upload(e.dataTransfer.files).then((m) => { if (m) void apply(m.hash); }); }}>
        <label className="lbl" style={{ marginTop: 0 }}>{t('bg.where')}</label>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('bg.where')}>
          {scopes.map((s) => (
            <button key={s.id} type="button" role="radio" aria-checked={scope === s.id} className="btn" data-testid={`bg-scope-${s.id}`}
              style={{ borderColor: scope === s.id ? 'var(--color-brand)' : undefined }} onClick={() => setScope(s.id)}>{s.label}</button>
          ))}
        </div>
        <div className="bg-scroll">
        <label className="lbl">{t('bg.pick')}</label>
        <div className="bg-grid">
          <AddMediaTile className="bg-tile" onAdded={(m) => void apply(m.hash)} />
          <button type="button" className="bg-tile" onClick={() => void apply(null)} data-testid="bg-none"><Ic icon={Ban} /> <span>{t('slide.noBackground')}</span></button>
          {media.filter((m) => m.hash !== brandLogo).map((m) => (
            <button key={m.hash} type="button" className="bg-tile" title={m.originalName} aria-current={added === m.hash ? 'true' : undefined} data-testid="bg-media" onClick={() => void apply(m.hash)}><Thumb media={m} /></button>
          ))}
        </div>
        <label className="lbl">{t('px.tab')} · Pexels</label>
        <PexelsPanel onPick={(hash) => void apply(hash)} />
        </div>
        <p className="mb-0 text-xs text-muted">{t('bg.hint')}</p>
      </div>
    </Modal>
  );
}
