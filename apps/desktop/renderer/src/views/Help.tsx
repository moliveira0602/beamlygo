import { createHelpSearch, helpArticles, type HelpArticle } from '@beamly/i18n';
import { ArrowRight, Compass } from 'lucide-react';
import { Fragment, useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useBible, useStore, useT } from '../store';
import { Ic, Modal } from '../ui';

const bold = (line: string): ReactNode[] => line.split('**').map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));

/** Parágrafos e passos numerados (linhas seguidas que começam por "- "). */
function Answer({ text }: { text: string }) {
  const blocks: Array<string | string[]> = [];
  for (const line of text.split('\n')) {
    const last = blocks.at(-1);
    if (!line.startsWith('- ')) blocks.push(line);
    else if (Array.isArray(last)) last.push(line.slice(2));
    else blocks.push([line.slice(2)]);
  }
  return <>{blocks.map((b, i) => (Array.isArray(b) ? <ol key={i}>{b.map((x, j) => <li key={j}><span>{bold(x)}</span></li>)}</ol> : <p key={i}>{bold(b)}</p>))}</>;
}

/** Ajuda: todas as dúvidas por tema, ou as que respondem ao que se escreve. Tudo local, sem internet. */
export function Help() {
  const open = useStore((s) => s.helpOpen);
  const setOpen = useStore((s) => s.setHelpOpen);
  const t = useT();
  return <Modal open={open} onOpenChange={setOpen} title={t('help.title')} width={920}><HelpBody /></Modal>;
}

function HelpBody() {
  const t = useT();
  const locale = useStore((s) => s.locale);
  const kind = useStore((s) => s.brand?.kind);
  const volunteer = useStore((s) => s.mode === 'volunteer');
  const { setView, setHelpOpen, setTourOpen } = useStore.getState();
  const bible = useBible();
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const all = useMemo(() => helpArticles(locale, kind, bible), [locale, kind, bible]);
  const search = useMemo(() => createHelpSearch(all), [all]);
  const query = useDeferredValue(q).trim();
  const list = useMemo(() => (query ? search(query) : all), [query, search, all]);
  const current: HelpArticle | undefined = list.find((a) => a.id === picked) ?? list[0];

  useEffect(() => { setPicked(null); listRef.current?.scrollTo({ top: 0 }); }, [query]);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const i = list.findIndex((a) => a.id === current?.id) + (e.key === 'ArrowDown' ? 1 : -1);
    const next = list[Math.max(0, Math.min(list.length - 1, i))];
    if (!next) return;
    setPicked(next.id);
    document.getElementById(`help-${next.id}`)?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <>
      <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKeyDown} placeholder={t('help.search')} aria-label={t('help.search')} data-testid="help-input"
        role="combobox" aria-expanded aria-controls="help-list" aria-activedescendant={current ? `help-${current.id}` : undefined} />
      <span className="sr-only" role="status">{query ? (list.length === 0 ? t('help.none') : list.length === 1 ? t('help.count1') : t('help.count', { n: list.length })) : ''}</span>
      <div className="help-grid">
        <div className="help-list" id="help-list" role="listbox" aria-label={t('help.title')} ref={listRef} data-testid="help-list">
          {list.map((a, i) => (
            <Fragment key={a.id}>
              {!query && a.topic !== list[i - 1]?.topic && <div className="help-topic" role="presentation">{t(`help.topic.${a.topic}`)}</div>}
              <div id={`help-${a.id}`} className="help-q" role="option" aria-selected={a.id === current?.id} data-testid="help-question" onClick={() => setPicked(a.id)}>{a.question}</div>
            </Fragment>
          ))}
          {list.length === 0 && <p className="m-0 p-3 text-muted" data-testid="help-none">{t('help.none')}</p>}
        </div>
        <div className="help-answer" data-testid="help-answer" key={current?.id}>
          {current && (
            <>
              <h3>{current.question}</h3>
              <Answer text={current.answer} />
              {current.view && !volunteer && (
                <button type="button" className="btn" data-testid="help-go" onClick={() => { setView(current.view!); setHelpOpen(false); }}>{t('help.go', { name: t(`nav.${current.view}`) })} <Ic icon={ArrowRight} /></button>
              )}
            </>
          )}
        </div>
      </div>
      <div className="help-foot">
        <button type="button" className="btn" data-testid="help-tour" onClick={() => { setHelpOpen(false); setTourOpen(true); }}><Ic icon={Compass} /> {t('help.tour')}</button>
        <span className="flex-1 select-text text-xs text-muted">{t('help.contact')}</span>
        <button type="button" className="btn" onClick={() => setHelpOpen(false)}>{t('common.close')}</button>
      </div>
    </>
  );
}
