import { useRef } from 'react';
import { api, mediaUrl } from '../api';
import { useStore, useT } from '../store';
import { EmptyState, Ic } from '../ui';
import { Images, Upload } from 'lucide-react';

const fmt = (n: number) => (n > 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

export function MediaView() {
  const { media, refresh, notify } = useStore();
  const t = useT();
  const input = useRef<HTMLInputElement>(null);

  const onFiles = async (files: FileList | null) => {
    for (const f of Array.from(files ?? [])) {
      try { await api.upload(f); } catch { notify(`${f.name}: ${t('media.unsupported')}`); }
    }
    await refresh('media');
    if (input.current) input.current.value = '';
  };

  return (
    <div className="flex-1 overflow-auto p-6">
      <div className="mb-1 flex items-center gap-3">
        <h2 className="m-0">{t('nav.media')}</h2>
        <button className="btn btn-primary" onClick={() => input.current?.click()}><Ic icon={Upload} /> {t('media.upload')}</button>
        <input ref={input} type="file" multiple hidden accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm" onChange={(e) => void onFiles(e.target.files)} />
      </div>
      <p className="mt-1 text-muted">{t('media.hint')}</p>
      {media.length === 0 ? <EmptyState icon={Images} title={t('media.emptyTitle')} text={t('media.emptyText')}><button className="btn btn-primary" onClick={() => input.current?.click()}><Ic icon={Upload} /> {t('media.upload')}</button></EmptyState> : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3">
          {media.map((m) => (
            <div key={m.hash} className="overflow-hidden rounded-md border border-line bg-panel">
              <div className="aspect-video bg-black">
                {m.mime.startsWith('video') ? <video src={mediaUrl(m.hash)} muted loop onMouseEnter={(e) => void e.currentTarget.play()} onMouseLeave={(e) => e.currentTarget.pause()} className="h-full w-full object-cover" /> : <img src={mediaUrl(m.hash)} alt={m.originalName} className="h-full w-full object-cover" />}
              </div>
              <div className="p-2 text-xs"><div className="truncate font-semibold">{m.originalName}</div><div className="text-muted">{m.mime.split('/')[1]} · {fmt(m.size)}</div></div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
