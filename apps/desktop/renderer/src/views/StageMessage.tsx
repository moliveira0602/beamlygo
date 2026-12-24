import { useEffect, useState } from 'react';
import { api } from '../api';
import { useT } from '../store';
import { SlidersHorizontal } from 'lucide-react';
import { Ic } from '../ui';

/**
 * Mensagem silenciosa para os monitores de palco. Vai só para o papel `stage`
 * (o servidor nunca a envia ao Display nem aos telemóveis) e não é guardada em disco.
 */
export function StageMessageBar() {
  const t = useT();
  const [text, setText] = useState('');
  const [active, setActive] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => { void api.stageMessage().then((r) => setActive(r.message?.text ?? null)).catch(() => {}); }, []);

  const send = async (value: string | null) => {
    setBusy(true);
    try { const r = await api.sendStageMessage(value); setActive(r.message?.text ?? null); if (value) setText(''); } finally { setBusy(false); }
  };

  // Quem não tem monitor de palco não precisa de ver o campo: fica um botão (e abre-se sozinho se houver mensagem no ar).
  if (!expanded && !active) return <button type="button" className="btn btn-ghost self-start text-muted" data-testid="stage-message-open" onClick={() => setExpanded(true)}><Ic icon={SlidersHorizontal} /> {t('stage.msgTitle')}</button>;

  return (
    <div className="rounded-md border border-line bg-panel px-3 py-2" data-testid="stage-message-bar">
      <div className="mb-2 text-[13px] font-semibold"><Ic icon={SlidersHorizontal} /> {t('stage.msgTitle')}</div>
      <div className="flex items-center gap-2">
        <input
          style={{ width: 'auto' }} className="min-w-0 flex-1" maxLength={240} value={text} placeholder={t('stage.msgPlaceholder')} data-testid="stage-message-input"
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && text.trim() && !busy) void send(text); }}
        />
        <button className="btn btn-primary shrink-0 whitespace-nowrap" disabled={!text.trim() || busy} onClick={() => void send(text)}>{t('stage.msgSend')}</button>
      </div>
      {active ? (
        <div className="mt-2 flex items-center gap-2 text-[13px]" data-testid="stage-message-active">
          <span className="text-muted">{t('stage.msgActive')}</span>
          <strong className="min-w-0 flex-1 truncate text-warn">{active}</strong>
          <button className="btn" disabled={busy} onClick={() => void send(null)}>{t('stage.msgClear')}</button>
        </div>
      ) : <div className="mt-1 text-xs text-muted">{t('stage.msgHint')}</div>}
    </div>
  );
}
