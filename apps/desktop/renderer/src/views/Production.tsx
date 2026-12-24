import { stripChords } from '@beamly/core';
import * as Tabs from '@radix-ui/react-tabs';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { FONT_STACKS, THEMES, resolveTheme, splitLyrics } from '@beamly/rendering';
import type { MessageKey } from '@beamly/i18n';
import type { Slide, SlideContentInput } from '@beamly/protocol';
import { SlideStage, primaryKeyLabel, type ShortcutAction } from '@beamly/ui';
import { api, mediaUrl, type MediaRow } from '../api';
import { useSafe, stageLogo, useStore, useT } from '../store';
import { ChevronLeft, ChevronRight, Eye, EyeOff, Image as ImageIcon, Lock, PanelRight, Pencil, SlidersHorizontal, TriangleAlert, X } from 'lucide-react';
import { Empty, Ic, Modal } from '../ui';
import { LibraryList } from './LibraryView';
import { SongPicker } from './Songs';
import { AddMediaTile, BackgroundDialog, Thumb, useUpload } from './Background';
import { PexelsPanel } from './Pexels';
import { FlowPanel, fmtDuration, StateChip, useMomentViews } from './Flow';
import { ReadyCheck } from './ReadyCheck';
import { StageMessageBar } from './StageMessage';
import { TimerChips, TimersPanel } from './Timers';

const KINDS = ['song', 'verse', 'topic', 'notice'] as const;

function Chip({ color, children }: { color: string; children: string }) {
  return <span style={{ background: color, color: '#0b0d10' }} className="rounded px-1.5 py-px text-[11px] font-bold">{children}</span>;
}

/** Seletor de tema do Display: amostras com a fonte e as cores reais; o tema nunca altera o texto. */
function ThemePicker({ value, onChange, onApplyAll }: { value: string | null | undefined; onChange(id: string): void; onApplyAll?: () => Promise<number> }) {
  const t = useT();
  const [done, setDone] = useState<number | null>(null);
  const current = resolveTheme(value).id;
  return (
    <>
      <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label={t('theme.label')} data-testid="theme-picker">
        {THEMES.map((th) => (
          <button key={th.id} type="button" role="radio" aria-checked={current === th.id} data-testid={`theme-${th.id}`} title={t(`theme.${th.id}` as MessageKey)}
            onClick={() => { setDone(null); onChange(th.id); }}
            style={{ background: th.background, color: th.color, fontFamily: FONT_STACKS[th.font], fontWeight: th.weight, textTransform: th.uppercase ? 'uppercase' : 'none', border: `2px solid ${current === th.id ? 'var(--color-brand)' : 'var(--color-line)'}`, borderRadius: 6, padding: '10px 0 6px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
            <span style={{ fontSize: 20, lineHeight: 1 }}>Aa</span>
            <span style={{ fontSize: 11, fontFamily: 'var(--font-sans)', fontWeight: 600, textTransform: 'none', color: th.color, opacity: 0.85 }}>{t(`theme.${th.id}` as MessageKey)}</span>
          </button>
        ))}
      </div>
      <div className="mt-1 text-xs text-muted">{t('theme.hint')}</div>
      {onApplyAll && (
        <button className="btn mt-1.5" data-testid="theme-apply-all" onClick={async () => setDone(await onApplyAll())}>{t('theme.applyAll')}</button>
      )}
      {done !== null && <span className="ml-2 text-xs text-muted">{t('theme.applied').replace('{n}', String(done))}</span>}
    </>
  );
}

/** Seletor de fundo de um slide: "Adicionar imagem" envia do computador e aplica logo. */
export function BackgroundPicker({ value, onChange }: { value: string | null; onChange(hash: string | null, kind: 'image' | 'video' | null): void }) {
  const [nature, setNature] = useState(false);
  const logoHash = useStore((s) => s.brand?.logo);
  const media = useStore((s) => s.media);
  const t = useT();
  const pick = (m: { hash: string; mime: string } | null) => onChange(m?.hash ?? null, m ? (m.mime.startsWith('video') ? 'video' : 'image') : null);
  return (
    <div className="flex flex-wrap gap-1.5">
      <AddMediaTile className="btn" onAdded={pick} />
      <button type="button" className="btn" data-testid="bg-browse" onClick={() => setNature(true)}><Ic icon={ImageIcon} /> {t('px.tab')}</button>
      <Modal open={nature} onOpenChange={setNature} title={`${t('px.tab')} · Pexels`} width={880}>
        <div className="bg-scroll"><PexelsPanel onPick={(hash, mime) => { setNature(false); pick({ hash, mime }); }} /></div>
      </Modal>
      <button className="btn" style={{ borderColor: value === null ? 'var(--color-brand)' : undefined }} onClick={() => pick(null)}>{t('slide.noBackground')}</button>
      {media.filter((m) => m.hash !== logoHash).map((m: MediaRow) => (
        <button key={m.hash} onClick={() => pick(m)} title={m.originalName} className="h-12 w-20 overflow-hidden rounded border p-0" style={{ borderColor: value === m.hash ? 'var(--color-brand)' : 'var(--color-line)' }}><Thumb media={m} /></button>
      ))}
    </div>
  );
}

function SlideList({ onRemove, onEdit }: { onRemove(s: Slide): void; onEdit(s: Slide): void }) {
  const { slides, live, serviceId, send, openService, moments } = useStore();
  const t = useT();
  const viewOf = useMomentViews();
  const [drag, setDrag] = useState<number | null>(null);

  const drop = async (to: number) => {
    if (drag === null || drag === to || !serviceId) return;
    const from = slides[drag]!; const target = slides[to]!;
    if (from.momentId !== target.momentId) { // largar noutro momento = passar para o fim desse momento
      setDrag(null);
      await api.assignSlides(target.momentId, [from.id]);
      await openService(serviceId);
      return;
    }
    const ids = slides.map((s) => s.id);
    const [moved] = ids.splice(drag, 1);
    ids.splice(to, 0, moved!);
    setDrag(null);
    await api.reorder(serviceId, ids);
    await openService(serviceId);
  };

  if (slides.length === 0) return <Empty>{t('slide.empty')}</Empty>;
  return (
    <ol className="m-0 list-none overflow-auto p-2">
      {slides.map((s, i) => {
        const header = moments.length > 0 && (i === 0 || slides[i - 1]!.momentId !== s.momentId);
        const mo = moments.find((m) => m.id === s.momentId);
        const isLive = live?.live?.slideId === s.id;
        const isPrev = live?.preview?.slideId === s.id;
        const stale = isLive && live!.live!.rev < s.rev;
        return (
          <Fragment key={s.id}>
          {header && (
            <li className="mb-1 mt-2 flex items-center gap-2 px-1 text-[11px] uppercase tracking-wide text-muted first:mt-0" data-testid="moment-header"
              style={{ cursor: mo ? 'pointer' : undefined }} onClick={() => mo && send({ type: 'preview.select', slideId: s.id })} title={mo ? t('flow.preview') : undefined}>
              <span className="truncate font-semibold" style={{ color: 'var(--color-ink)' }}>{mo ? mo.title : t('flow.noMoment')}</span>
              {mo && <StateChip view={viewOf(mo)} />}
              {mo && mo.plannedSeconds > 0 && <span>{fmtDuration(mo.plannedSeconds)}</span>}
            </li>
          )}
          <li draggable onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => void drop(i)}
            onClick={() => send({ type: 'preview.select', slideId: s.id })} onDoubleClick={() => send({ type: 'live.goto', slideId: s.id })}
            className="group mb-1.5 flex cursor-pointer gap-2 rounded-md border p-2"
            style={{ background: 'var(--color-panel)', borderColor: isLive ? 'var(--color-live)' : isPrev ? 'var(--color-preview)' : 'var(--color-line)', borderWidth: isLive || isPrev ? 2 : 1 }}>
            <span className="w-5 pt-0.5 text-right text-xs text-muted">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <div className="mb-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                <span>{t(`slide.kind.${s.content.kind}`)}</span>
                {s.content.groupLabel && <span className="truncate">· {s.content.groupLabel}</span>}
                {isLive && <Chip color="var(--color-live)">{t('live.onAir')}</Chip>}
                {isPrev && !isLive && <Chip color="var(--color-preview)">{t('live.previewChip')}</Chip>}
                {stale && <Chip color="var(--color-warn)">{t('live.editedChip')}</Chip>}
              </div>
              <div className="line-clamp-2 whitespace-pre-line text-[13px]">{s.content.text}</div>
            </div>
            <div className="flex flex-col gap-0.5 self-start">
              <button className="btn btn-ghost px-1.5 opacity-0 focus-visible:opacity-100 group-hover:opacity-100" style={isPrev ? { opacity: 1 } : undefined} title={t('slide.edit')} data-testid="slide-edit" onClick={(e) => { e.stopPropagation(); onEdit(s); }} aria-label={t('slide.edit')}><Ic icon={Pencil} size={14} /></button>
              <button className="btn btn-ghost px-1.5 opacity-0 focus-visible:opacity-100 group-hover:opacity-100" title={t('slide.remove')} onClick={(e) => { e.stopPropagation(); onRemove(s); }} aria-label={t('slide.remove')}><Ic icon={X} size={14} /></button>
            </div>
          </li>
          </Fragment>
        );
      })}
    </ol>
  );
}

function Editor() {
  const { slides, live, serviceId, openService } = useStore();
  const t = useT();
  const slide = slides.find((s) => s.id === live?.preview?.slideId) ?? null;
  const [c, setC] = useState<SlideContentInput | null>(null);
  const [note, setNote] = useState('');
  const [stageNote, setStageNote] = useState('');
  const pending = useRef<{ id: string; content?: SlideContentInput; note?: string; stageNote?: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const inflight = useRef(0);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');

  const flush = async () => {
    clearTimeout(timer.current);
    const p = pending.current; pending.current = null;
    if (!p) return;
    let failed = false;
    const bad = () => { failed = true; };
    setSaveState('saving');
    inflight.current++;
    if (p.content) await api.updateSlide(p.id, p.content).catch(bad);
    if (p.note !== undefined) await api.setNote(p.id, p.note).catch(bad);
    if (p.stageNote !== undefined) await api.setStageNote(p.id, p.stageNote).catch(bad);
    inflight.current--;
    setSaveState(failed ? 'failed' : 'saved');
    if (serviceId && p.content && !failed) void useStore.getState().refresh('slides');
  };
  const queue = (patch: { content?: SlideContentInput; note?: string; stageNote?: string }) => {
    if (!slide) return;
    pending.current = { id: slide.id, ...pending.current, ...patch };
    setSaveState('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 700);
  };

  // Ao mudar de slide, grava o que estava pendente e carrega o novo.
  useEffect(() => {
    void flush();
    setC(slide ? { ...slide.content } : null);
    setNote(slide?.note ?? '');
    setStageNote(slide?.stageNote ?? '');
    setSaveState('idle');
    return () => { void flush(); };
  }, [slide?.id]);
  void openService;
  // O fundo pode mudar por fora (janela "Fundo"): recarrega, senão a próxima tecla gravava o conteúdo antigo por cima.
  useEffect(() => { if (slide && !pending.current && inflight.current === 0) setC({ ...slide.content }); }, [slide?.rev]);

  if (!slide || !c) return <Empty>{t('slide.empty')}</Empty>;
  const set = (patch: Partial<SlideContentInput>) => { const next = { ...c, ...patch }; setC(next); queue({ content: next }); };

  return (
    <div className="overflow-auto p-3">
      <div role="status" data-testid="save-state" data-state={saveState} className="h-4 text-right text-xs" style={{ color: saveState === 'failed' ? 'var(--color-live)' : 'var(--color-muted)' }}>
        {saveState === 'saving' ? t('save.saving') : saveState === 'saved' ? t('save.saved') : saveState === 'failed' ? t('save.failed') : ''}
      </div>
      <label className="lbl" style={{ marginTop: 2 }}>{t('slide.title')}</label>
      <input value={c.title} onChange={(e) => set({ title: e.target.value })} />
      {(c.kind === 'verse' || c.reference) && (<><label className="lbl">{t('slide.reference')}</label><input value={c.reference ?? ''} placeholder={t('slide.verseRef')} onChange={(e) => set({ reference: e.target.value || null })} /></>)}
      <label className="lbl">{t('slide.text')}</label>
      <textarea rows={7} value={c.text} onChange={(e) => set({ text: e.target.value })} />
      <label className="lbl">{t('slide.background')}</label>
      <BackgroundPicker value={c.backgroundMediaId ?? null} onChange={(h, k) => set({ backgroundMediaId: h, backgroundKind: k })} />
      <label className="lbl">{t('theme.label')}</label>
      <ThemePicker value={c.themeId} onChange={(id) => set({ themeId: id })} onApplyAll={async () => {
        const id = resolveTheme(c.themeId).id;
        const others = slides.filter((x) => x.id !== slide.id && resolveTheme(x.content.themeId).id !== id);
        for (const o of others) await api.updateSlide(o.id, { ...o.content, themeId: id }).catch(() => {});
        await flush();
        void useStore.getState().refresh('slides');
        return others.length + 1;
      }} />
      <MomentSelect slide={slide} />
      <label className="lbl">{t('slide.note')}</label>
      <textarea rows={3} value={note} onChange={(e) => { setNote(e.target.value); queue({ note: e.target.value }); }} />
      <div className="mt-1 text-xs text-muted"><Ic icon={Lock} size={13} /> {t('slide.noteHint')}</div>
      <label className="lbl">{t('stage.noteLabel')}</label>
      <textarea rows={2} data-testid="stage-note-input" value={stageNote} onChange={(e) => { setStageNote(e.target.value); queue({ stageNote: e.target.value }); }} />
      <div className="mt-1 text-xs text-muted"><Ic icon={SlidersHorizontal} size={13} /> {t('stage.noteHint')}</div>
    </div>
  );
}

function MomentSelect({ slide }: { slide: Slide }) {
  const t = useT();
  const { moments, serviceId, openService } = useStore();
  if (moments.length === 0) return null;
  return (
    <>
      <label className="lbl">{t('flow.moment')}</label>
      <select value={slide.momentId ?? ''} data-testid="slide-moment" onChange={async (e) => { await api.assignSlides(e.target.value || null, [slide.id]); if (serviceId) await openService(serviceId); }}>
        <option value="">{t('flow.noMoment')}</option>
        {moments.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
      </select>
    </>
  );
}

function AddPanel() {
  const { serviceId, openService, slides } = useStore();
  const t = useT();
  const [kind, setKind] = useState<(typeof KINDS)[number]>('song');
  const [title, setTitle] = useState(''); const [text, setText] = useState(''); const [ref, setRef] = useState('');
  const [bg, setBg] = useState<{ hash: string | null; kind: 'image' | 'video' | null }>({ hash: null, kind: null });
  const [toLib, setToLib] = useState(false);

  const build = (): SlideContentInput[] => {
    // Os slides novos herdam o tema do último slide do culto, para o culto ficar coerente sem trabalho extra.
    const base = { backgroundMediaId: bg.hash, backgroundKind: bg.kind, themeId: slides.at(-1)?.content.themeId ?? null };
    if (kind === 'song') return splitLyrics(stripChords(text)).map((b, i) => ({ ...base, kind: 'song', title: `${i + 1}`, text: b, reference: null, groupLabel: title.trim() || null }));
    if (kind === 'verse') return [{ ...base, kind, title: ref, text: text.trim(), reference: ref.trim(), groupLabel: null }];
    return [{ ...base, kind, title: title.trim() || t(`slide.kind.${kind}`), text: text.trim(), reference: null, groupLabel: null }];
  };
  const valid = text.trim().length > 0 && (kind !== 'verse' || ref.trim().length > 0);

  const add = async () => {
    if (!serviceId || !valid) return;
    const contents = build();
    await api.addSlides(serviceId, contents);
    if (toLib && kind === 'song') await api.songFromText(title, text);
    else if (toLib && kind === 'verse') await api.saveLibrary({ kind, title: ref.trim() || 'Sem título', contents });
    setText(''); setTitle(''); setRef(''); setToLib(false);
    await openService(serviceId);
  };

  return (
    <div className="overflow-auto p-3">
      <Tabs.Root value={kind} onValueChange={(v) => setKind(v as typeof kind)}>
        <Tabs.List className="mb-2 flex gap-1">
          {KINDS.map((k) => <Tabs.Trigger key={k} value={k} className="btn" style={{ borderColor: kind === k ? 'var(--color-brand)' : undefined }}>{t(`slide.kind.${k}`)}</Tabs.Trigger>)}
        </Tabs.List>
      </Tabs.Root>
      {kind === 'song' && (<><label className="lbl">{t('slide.songName')}</label><input value={title} onChange={(e) => setTitle(e.target.value)} /></>)}
      {kind === 'verse' && (<><label className="lbl">{t('slide.reference')}</label><input value={ref} placeholder={t('slide.verseRef')} onChange={(e) => setRef(e.target.value)} /></>)}
      {kind === 'topic' && (<><label className="lbl">{t('slide.title')}</label><input value={title} onChange={(e) => setTitle(e.target.value)} /></>)}
      <label className="lbl">{kind === 'song' ? t('slide.lyrics') : t('slide.text')}</label>
      <textarea rows={kind === 'song' ? 9 : 5} value={text} onChange={(e) => setText(e.target.value)} />
      {kind === 'song' && <div className="mt-1 text-xs text-muted">{t('slide.lyricsHint')}</div>}
      <label className="lbl">{t('slide.background')}</label>
      <BackgroundPicker value={bg.hash} onChange={(hash, k) => setBg({ hash, kind: k })} />
      {(kind === 'song' || kind === 'verse') && (
        <label className="mt-3 flex items-center gap-2 text-[13px]"><input type="checkbox" style={{ width: 'auto' }} checked={toLib} onChange={(e) => setToLib(e.target.checked)} />{t('slide.saveToLibrary')}</label>
      )}
      <button className="btn btn-primary mt-3 w-full justify-center" disabled={!valid || !serviceId} onClick={() => void add()}>{t('slide.addToService')}</button>
    </div>
  );
}

function Monitor({ label, color, className, children }: { label: string; color: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={`min-w-0 ${className ?? ''}`}>
      <div className="mb-1 flex items-center gap-2 text-xs font-bold tracking-wider" style={{ color }}><span className="inline-block h-2 w-2 rounded-full" style={{ background: color }} />{label}</div>
      {children}
    </div>
  );
}

export function Production() {
  const brand = useStore((st) => st.brand);
  const { live, liveSlide, previewSlide, recoverySlide, slides, serviceId, margin, send, openService, guarded } = useStore();
  const t = useT();
  const safe = useSafe();
  const bindings = useStore((s) => s.bindings);
  const hint = (a: ShortcutAction) => primaryKeyLabel(bindings, a);
  const [overflow, setOverflow] = useState(false);
  const [toRemove, setToRemove] = useState<Slide | null>(null);
  const [bgOpen, setBgOpen] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const upload = useUpload();
  // Largar uma imagem em cima do culto: entra na Multimédia e abre a escolha de onde aplicar.
  const dropMedia = (e: React.DragEvent) => {
    if (e.dataTransfer.files.length === 0) return; // arrastar slides para reordenar não passa por aqui
    e.preventDefault();
    void upload(e.dataTransfer.files).then((m) => { if (m) { setAdded(m.hash); setBgOpen(true); } });
  };
  const [panel, setPanel] = useState<'edit' | 'add' | 'library' | 'flow' | 'timers'>('edit');
  // O painel (editar, adicionar, biblioteca, fluxo) fica fechado por defeito para o ecrã mostrar o que está no ar.
  // Um culto vazio abre-o sempre em "Adicionar"; a escolha do operador fica guardada.
  const [panelPref, setPanelPref] = useState(() => localStorage.getItem('beamly.panel') === '1');
  const setPanelOpen = (v: boolean) => { setPanelPref(v); localStorage.setItem('beamly.panel', v ? '1' : '0'); };
  const empty = slides.length === 0;
  const panelOpen = panelPref || empty;
  useEffect(() => { if (empty) setPanel('add'); }, [empty, serviceId]);
  const editSlide = (s: Slide) => { send({ type: 'preview.select', slideId: s.id }); setPanel('edit'); setPanelOpen(true); };
  const svc = useStore((s) => s.services.find((x) => x.id === serviceId));
  const preview = useMemo(() => (previewSlide ? { id: previewSlide.id, rev: previewSlide.rev, content: previewSlide.content } : null), [previewSlide]);
  const outdated = !!(live?.preview && live.live && live.preview.slideId === live.live.slideId && live.preview.rev > live.live.rev);

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }} onDrop={dropMedia}>
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-2">
        <strong className="mr-2 truncate text-[15px]">{svc?.name}</strong>
        <button className="btn" onClick={() => send({ type: 'live.prev' })}><Ic icon={ChevronLeft} /> {t('live.prev')} <span className="kbd">{hint('prev')}</span></button>
        <button className="btn" onClick={() => send({ type: 'live.next' })} data-testid="live-next">{t('live.next')} <Ic icon={ChevronRight} /> <span className="kbd">{hint('next')}</span></button>
        <button className="btn btn-live" onClick={() => send({ type: 'live.take' })} disabled={!live?.preview}>{t('live.take')} <span className="kbd" style={{ color: '#fff' }}>{hint('take')}</span></button>
        <button className="btn" style={{ borderColor: live?.blank ? 'var(--color-warn)' : undefined }} onClick={() => send({ type: 'live.blank' })} data-testid="live-blank"><Ic icon={live?.blank ? Eye : EyeOff} /> {live?.blank ? t('live.unblank') : t('live.blank')} <span className="kbd">{hint('blank')}</span></button>
        <button className="btn" onClick={() => send({ type: 'live.stop' })} disabled={!live?.live}>{t('live.stop')}</button>
        <button className="btn" data-testid="bg-open" disabled={empty} onClick={() => { setAdded(null); setBgOpen(true); }}><Ic icon={ImageIcon} /> {t('slide.background')}</button>
        <ReadyCheck />
        <TimerChips />
        <button className="btn ml-auto" data-testid="panel-toggle" aria-pressed={panelOpen} aria-controls="prod-panel" title={t(panelOpen ? 'panel.hide' : 'panel.show')}
          onClick={() => setPanelOpen(!panelOpen)} style={{ borderColor: panelOpen ? 'var(--color-brand)' : undefined }}><Ic icon={PanelRight} /> {t('panel.label')}</button>
        <label className="flex flex items-center gap-2 text-[13px]" title={t('live.directHint')}>
          <input type="checkbox" style={{ width: 'auto' }} checked={!!live?.direct} onChange={(e) => send({ type: 'live.direct', on: e.target.checked })} />{t('live.direct')}
        </label>
      </div>

      <div className="relative flex min-h-0 flex-1">
        <div className="prod-list flex shrink-0 flex-col border-r border-line">
          <SlideList onRemove={setToRemove} onEdit={editSlide} />
        </div>

        <div className="prod-main flex min-w-0 flex-1 flex-col gap-3 overflow-auto p-4">
          <div className="prod-monitors">
            <Monitor label={t('live.preview').toUpperCase()} color="var(--color-preview)">
              <SlideStage slide={preview} logo={stageLogo(brand)} marginPct={margin} mediaUrl={mediaUrl} onOverflow={setOverflow} style={{ width: '100%', border: '2px solid var(--color-preview)', borderRadius: 6 }} />
            </Monitor>
            <Monitor className="mon-live" label={`${t('live.live').toUpperCase()}${live?.blank ? ' · ' + t('live.blanked') : ''}`} color="var(--color-live)">
              <SlideStage slide={liveSlide} idle logo={stageLogo(brand)} blank={live?.blank} marginPct={margin} mediaUrl={mediaUrl} style={{ width: '100%', border: '2px solid var(--color-live)', borderRadius: 6 }} />
            </Monitor>
          </div>
          <StageMessageBar />
          {overflow && <div className="rounded-md border border-warn px-3 py-2 text-[13px] text-warn"><Ic icon={TriangleAlert} /> {t('slide.overflow')}</div>}
          {outdated && <div className="rounded-md border border-warn px-3 py-2 text-[13px] text-warn"><Ic icon={Pencil} /> {t('live.outdated')}</div>}
          {!live?.live && <div className="text-muted">{t('live.nothing')}</div>}
          <div className="mt-auto text-[11px] text-muted">{slides.length} slides</div>
        </div>

        {panelOpen && <div id="prod-panel" data-testid="prod-panel" className="prod-panel flex shrink-0 flex-col border-l border-line">
          <div className="flex border-b border-line">
            {(['edit', 'add', 'library', 'flow', 'timers'] as const).map((p) => (
              <button key={p} data-testid={`panel-tab-${p}`} className="flex-auto border-0 bg-transparent px-2 py-2.5" style={{ borderBottom: panel === p ? '2px solid var(--color-brand)' : '2px solid transparent', color: panel === p ? 'var(--color-ink)' : 'var(--color-muted)' }} onClick={() => setPanel(p)}>
                {p === 'edit' ? t('slide.edit') : p === 'add' ? t('slide.add') : p === 'library' ? t('nav.library') : p === 'flow' ? t('flow.tab') : t('tm.tab')}
              </button>
            ))}
            <button className="border-0 bg-transparent px-2.5 text-muted hover:text-ink" aria-label={t('panel.hide')} title={t('panel.hide')} onClick={() => setPanelOpen(false)}><Ic icon={X} size={15} /></button>
          </div>
          {panel === 'edit' && <Editor />}
          {panel === 'add' && <AddPanel />}
          {panel === 'library' && <><SongPicker insertInto={serviceId} /><LibraryList insertInto={serviceId} /></>}
          {panel === 'flow' && <FlowPanel />}
          {panel === 'timers' && <TimersPanel />}
        </div>}
      </div>

      <BackgroundDialog open={bgOpen} onOpenChange={setBgOpen} added={added} />

      <Modal open={!!live?.recovery} onOpenChange={() => {}} title={t('recovery.title')}>
        <p className="mt-0 text-muted">{t('recovery.body')}</p>
        {recoverySlide && (
          <SlideStage slide={{ id: recoverySlide.id, rev: recoverySlide.rev, content: recoverySlide.content }} marginPct={margin} mediaUrl={mediaUrl} style={{ width: '100%', borderRadius: 6, border: '1px solid var(--color-line)' }} />
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn" onClick={() => send({ type: 'live.discard' })}>{t('recovery.discard')}</button>
          <button className="btn btn-primary" onClick={() => send({ type: 'live.resume' })}>{t('recovery.resume')}</button>
        </div>
      </Modal>

      <Modal open={!!toRemove} onOpenChange={(o) => !o && setToRemove(null)} title={t('slide.remove')}>
        <p className="mt-0 whitespace-pre-line text-muted">{toRemove?.content.text.slice(0, 160)}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn" onClick={() => setToRemove(null)}>{t('common.cancel')}</button>
          <button className="btn btn-live" disabled={safe.active} title={safe.active ? t('safe.locked') : undefined} onClick={async () => { if (toRemove && serviceId) { const ok = await guarded(() => api.removeSlide(toRemove.id)); setToRemove(null); if (ok) await openService(serviceId); } }}>{t('common.delete')}</button>
        </div>
      </Modal>
    </div>
  );
}
