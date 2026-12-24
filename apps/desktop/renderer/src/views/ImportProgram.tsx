import { useEffect, useRef, useState } from 'react';
import { FileUp, Trash2, X } from 'lucide-react';
import { MOMENT_KINDS, type BibleTranslation, type MomentKind } from '@beamly/protocol';
import { api, ApiError, type ProgramDraft, type ProgramMoment } from '../api';
import { useStore, useT } from '../store';
import { Ic, Modal } from '../ui';

const ITEM_KINDS = ['song', 'verse', 'topic', 'notice'] as const;
const ERRORS = ['unsupported_format', 'unreadable', 'no_text', 'too_large', 'password'];
const MAX_BYTES = 10 * 1024 * 1024;

const preferred = (list: BibleTranslation[]) => {
  let saved: string | null = null;
  try { saved = localStorage.getItem('beamly.bible.primary'); } catch { /* sem armazenamento */ }
  return list.find((x) => x.id === saved)?.id ?? list.find((x) => x.language.startsWith('pt'))?.id ?? list[0]?.id ?? '';
};

/**
 * Importar a programação de um PDF, Word ou texto: escolher → REVER → criar. Nada é gravado antes de "Criar culto",
 * e o diálogo não se fecha com um clique fora (perdiam-se as correções).
 */
export function ImportProgram({ open, onOpenChange }: { open: boolean; onOpenChange(o: boolean): void }) {
  const t = useT();
  const { locale, notify, refresh, openService } = useStore();
  const [translations, setTranslations] = useState<BibleTranslation[]>([]);
  const [translation, setTranslation] = useState('');
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<ProgramDraft | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(null); setText(''); setError(''); setBusy(false);
    void api.bibleTranslations().then((list) => { setTranslations(list); setTranslation(preferred(list)); }).catch(() => setTranslations([]));
  }, [open]);

  const fail = (e: unknown) => {
    const code = e instanceof ApiError ? e.code : '';
    setError(ERRORS.includes(code) ? t(`prog.err.${code}` as 'prog.err.unreadable') : t('prog.err.generic'));
  };

  const analyse = async (source: File | string) => {
    setError('');
    if (typeof source !== 'string' && source.size > MAX_BYTES) { setError(t('prog.err.too_large')); return; }
    setBusy(true);
    try {
      const d = await api.parseProgram(source, translation || null, locale);
      if (d.moments.length === 0) { setError(t('prog.err.no_moments')); return; }
      setDraft(d);
      setName(d.title || (typeof source === 'string' ? '' : source.name.replace(/\.[^.]+$/, '')));
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const create = async () => {
    if (!draft) return;
    setBusy(true); setError('');
    try {
      const moments = draft.moments.map((m) => ({ ...m, title: m.title.trim() || t(`flow.kind.${m.kind}`), items: m.items.filter((i) => i.text.trim()) }));
      const { service, report } = await api.createFromProgram({ name: name.trim(), translation: translation || null, locale, moments });
      await refresh('services');
      await openService(service.id);
      onOpenChange(false);
      const missing = report.songsMissing + report.versesMissing;
      notify(missing ? t('prog.createdMissing', { n: report.slides, m: missing }) : t('prog.created', { n: report.slides }));
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const patchMoment = (i: number, patch: Partial<ProgramMoment>) =>
    setDraft((d) => d && { ...d, moments: d.moments.map((m, j) => (j === i ? { ...m, ...patch } : m)) });

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t('prog.title')} wide sticky>
      <div data-testid="prog-dialog">
        {!draft ? (
          <>
            <p className="mt-0 text-muted">{t('prog.intro')}</p>
            {translations.length > 0 && (
              <>
                <label className="lbl">{t('prog.translation')}</label>
                <select value={translation} onChange={(e) => setTranslation(e.target.value)}>
                  {translations.map((x) => <option key={x.id} value={x.id}>{x.abbreviation} — {x.name}</option>)}
                </select>
              </>
            )}
            <div className="mt-3">
              <input ref={fileRef} type="file" accept=".pdf,.docx,.txt,.text" hidden data-testid="prog-file"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void analyse(f); }} />
              <button className="btn btn-primary" disabled={busy} onClick={() => fileRef.current?.click()}><Ic icon={FileUp} /> {busy ? t('prog.reading') : t('prog.choose')}</button>
            </div>
            <label className="lbl">{t('prog.paste')}</label>
            <textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('prog.pasteHint')} data-testid="prog-paste" />
          </>
        ) : (
          <>
            <label className="lbl">{t('svc.name')}</label>
            <input value={name} onChange={(e) => setName(e.target.value)} data-testid="prog-name" />
            <p className="mb-2 text-[13px] text-muted">{t('prog.review')}</p>
            <div className="prog-review">
              {draft.moments.map((m, i) => (
                <section key={i} className="prog-moment" data-testid="prog-moment">
                  <div className="prog-row">
                    <select value={m.kind} aria-label={t('flow.type')} onChange={(e) => patchMoment(i, { kind: e.target.value as MomentKind })} style={{ width: 150 }}>
                      {MOMENT_KINDS.map((k) => <option key={k} value={k}>{t(`flow.kind.${k}`)}</option>)}
                    </select>
                    <input value={m.title} aria-label={t('flow.title')} onChange={(e) => patchMoment(i, { title: e.target.value })} />
                    <button className="btn btn-ghost btn-danger px-1" title={t('prog.removeMoment')} aria-label={t('prog.removeMoment')}
                      onClick={() => setDraft({ ...draft, moments: draft.moments.filter((_, j) => j !== i) })}><Ic icon={Trash2} size={14} /></button>
                  </div>
                  <div className="prog-row">
                    <input value={m.responsible} placeholder={t('flow.responsible')} aria-label={t('flow.responsible')} onChange={(e) => patchMoment(i, { responsible: e.target.value })} />
                    <input type="number" min={0} max={1440} value={m.plannedSeconds ? Math.round(m.plannedSeconds / 60) : ''} placeholder={t('flow.minutes')} aria-label={t('flow.minutes')} style={{ width: 150 }}
                      onChange={(e) => patchMoment(i, { plannedSeconds: Math.min(1440, Math.max(0, Math.round(Number(e.target.value) || 0))) * 60 })} />
                  </div>
                  {m.items.map((it, k) => (
                    <div key={k} className="prog-row prog-item" data-testid="prog-item">
                      <select value={it.kind} aria-label={t('flow.type')} style={{ width: 120 }}
                        onChange={(e) => patchMoment(i, { items: m.items.map((x, j) => (j === k ? { kind: e.target.value as typeof it.kind, text: x.text } : x)) })}>
                        {ITEM_KINDS.map((x) => <option key={x} value={x}>{t(`slide.kind.${x}`)}</option>)}
                      </select>
                      <input value={it.text} aria-label={t('slide.text')} onChange={(e) => patchMoment(i, { items: m.items.map((x, j) => (j === k ? { kind: x.kind, text: e.target.value } : x)) })} />
                      {it.kind === 'song' && it.songTitle && <span className="prog-tag" title={it.songTitle}>{t('prog.inLibrary')}</span>}
                      {it.kind === 'song' && it.songTitle === null && <span className="prog-tag prog-warn">{t('prog.titleOnly')}</span>}
                      {it.kind === 'verse' && it.found === false && <span className="prog-tag prog-warn">{t('prog.noVerse')}</span>}
                      <button className="btn btn-ghost px-1" title={t('common.delete')} aria-label={t('common.delete')}
                        onClick={() => patchMoment(i, { items: m.items.filter((_, j) => j !== k) })}><Ic icon={X} size={14} /></button>
                    </div>
                  ))}
                  {m.notes && <textarea rows={2} value={m.notes} aria-label={t('flow.notes')} onChange={(e) => patchMoment(i, { notes: e.target.value })} />}
                </section>
              ))}
              {draft.ignored.length > 0 && (
                <details className="text-[13px] text-muted" data-testid="prog-ignored">
                  <summary>{t('prog.ignored', { n: draft.ignored.length })}</summary>
                  <ul>{draft.ignored.map((l, i) => <li key={i}>{l}</li>)}</ul>
                </details>
              )}
            </div>
          </>
        )}
        {error && <p className="mb-0 text-[13px]" role="alert" style={{ color: 'var(--color-warn)' }} data-testid="prog-error">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn" onClick={() => onOpenChange(false)}>{t('common.cancel')}</button>
          {draft
            ? <><button className="btn" onClick={() => { setDraft(null); setError(''); }}>{t('prog.back')}</button>
              <button className="btn btn-primary" disabled={busy || !name.trim() || draft.moments.length === 0} onClick={() => void create()} data-testid="prog-create">{t('prog.create')}</button></>
            : <button className="btn btn-primary" disabled={busy || !text.trim()} onClick={() => void analyse(text)} data-testid="prog-analyse">{t('prog.analyse')}</button>}
        </div>
      </div>
    </Modal>
  );
}
