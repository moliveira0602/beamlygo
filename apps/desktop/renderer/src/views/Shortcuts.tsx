import { useEffect, useState } from 'react';
import {
  COMBO_ACTIONS, DEFAULT_BINDINGS, SHORTCUT_ACTIONS, addActionKey, checkActionKey, checkComboKey, keyLabel, normalizeKey,
  removeActionKey, resetAction, resetCombo, setComboKey, type Bindings, type ComboAction, type ShortcutAction,
} from '@beamly/ui';
import { Plus, RotateCcw, X } from 'lucide-react';
import { useSafe, useStore, useT } from '../store';
import { Ic } from '../ui';

const ACTION_LABEL = { next: 'shortcuts.next', prev: 'shortcuts.prev', take: 'shortcuts.take', blank: 'shortcuts.blank', selectUp: 'shortcuts.up', selectDown: 'shortcuts.down' } as const;
const COMBO_LABEL = { quickFind: 'qf.title', quickBible: 'qb.title', projection: 'sc.projection' } as const;
type Capture = { kind: 'key'; action: ShortcutAction } | { kind: 'combo'; action: ComboAction };

const sameKeys = (a: string[], b: string[]) => a.length === b.length && a.every((k, i) => k === b[i]);

/** Editor dos atalhos (Definições). Cada alteração é validada e guardada logo; nada fica a meio. */
export function ShortcutsEditor() {
  const t = useT();
  const safe = useSafe();
  const bindings = useStore((s) => s.bindings);
  const setBindings = useStore((s) => s.setBindings);
  const [capture, setCapture] = useState<Capture | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const mac = window.beamly?.platform === 'darwin';
  const modLabel = mac ? '⌘' : 'Ctrl+';
  const globalLabel = mac ? '⌥⌘' : 'Ctrl+Alt+';
  const locked = safe.active;

  const fail = (text: string) => setMsg({ text, ok: false });
  const apply = async (next: Bindings) => {
    const r = await setBindings(next);
    if (r === 'ok') setMsg({ text: t('sc.saved'), ok: true });
    else fail(r === 'taken' ? t('sc.err.taken') : r === 'safe' ? t('sc.err.safe') : t('sc.err.save'));
    return r === 'ok';
  };

  useEffect(() => {
    if (!capture) return;
    const onKey = (e: KeyboardEvent) => {
      if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Dead'].includes(e.key)) return; // um modificador sozinho não é uma tecla
      e.preventDefault(); e.stopPropagation(); // a tecla gravada não pode disparar a ação enquanto a escolhe
      if (e.key === 'Escape') { setCapture(null); setMsg(null); return; }
      if (capture.kind === 'key') {
        if (e.ctrlKey || e.metaKey || e.altKey) return fail(t('sc.err.mod'));
        const c = checkActionKey(bindings, capture.action, e.key);
        if (!c.ok) return fail(c.reason === 'conflict' ? t('sc.err.conflict', { action: t(ACTION_LABEL[c.with!]) }) : c.reason === 'reserved' ? t('sc.err.reserved') : t('sc.err.invalid'));
        setCapture(null);
        void apply(addActionKey(bindings, capture.action, e.key));
      } else {
        // A letra vem de `code` (com Alt o `key` pode ser um símbolo no macOS).
        const m = /^Key([A-Z])$/.exec(e.code) ?? /^Digit(\d)$/.exec(e.code);
        const letter = m ? normalizeKey(m[1]!) : normalizeKey(e.key);
        const c = checkComboKey(bindings, capture.action, letter);
        if (!c.ok) return fail(c.reason === 'conflict' ? t('sc.err.conflict', { action: t(COMBO_LABEL[c.with!]) }) : c.reason === 'reserved' ? t('sc.err.system') : t('sc.err.invalid'));
        setCapture(null);
        void apply(setComboKey(bindings, capture.action, letter));
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [capture, bindings]);

  const start = (c: Capture) => { setMsg(null); setCapture(c); };
  const isDefault = JSON.stringify(bindings) === JSON.stringify(DEFAULT_BINDINGS);
  const isCap = (kind: Capture['kind'], action: string) => capture?.kind === kind && capture.action === action;

  return (
    <div data-testid="shortcuts-editor">
      <h3 className="mt-0">{t('shortcuts.title')}</h3>
      <p className="mt-0 text-[13px] text-muted">{t('sc.hint')}</p>
      <fieldset disabled={locked} className="m-0 border-0 p-0" style={{ opacity: locked ? 0.55 : 1 }}>
        <div className="grid items-start gap-x-10 lg:grid-cols-2">
        <div>
        <div className="sc-group mt-0">{t('sc.live')}</div>
        <table className="w-full text-[13px]"><tbody>
          {SHORTCUT_ACTIONS.map((a) => (
            <tr key={a} className="border-b border-line" data-testid={`sc-row-${a}`}>
              <td className="w-[46%] py-2 pr-3">{t(ACTION_LABEL[a])}</td>
              <td className="py-2">
                <span className="sc-keys">
                  {bindings.keys[a].map((k) => (
                    <span key={k} className="sc-key" data-testid={`sc-key-${a}`}>
                      <kbd className="kbd">{keyLabel(k)}</kbd>
                      {bindings.keys[a].length > 1 && (
                        <button type="button" className="sc-x" aria-label={`${t('sc.remove')}: ${keyLabel(k)}`} title={t('sc.remove')} data-testid={`sc-remove-${a}-${k === ' ' ? 'space' : k}`}
                          onClick={() => void apply(removeActionKey(bindings, a, k))}><Ic icon={X} size={12} /></button>
                      )}
                    </span>
                  ))}
                  {isCap('key', a)
                    ? <span className="sc-press" role="status" data-testid="sc-capturing">{t('sc.press')}</span>
                    : <button type="button" className="btn sc-btn" data-testid={`sc-add-${a}`} onClick={() => start({ kind: 'key', action: a })}><Ic icon={Plus} size={13} /> {t('sc.add')}</button>}
                  {!sameKeys(bindings.keys[a], DEFAULT_BINDINGS.keys[a]) && (
                    <button type="button" className="sc-link" data-testid={`sc-reset-${a}`} onClick={() => void apply(resetAction(bindings, a))}><Ic icon={RotateCcw} size={12} /> {t('sc.reset')}</button>
                  )}
                </span>
              </td>
            </tr>
          ))}
        </tbody></table>
        </div>

        <div>
        <div className="sc-group mt-0">{t('sc.general')}</div>
        <table className="w-full text-[13px]"><tbody>
          {COMBO_ACTIONS.map((a) => (
            <tr key={a} className="border-b border-line" data-testid={`sc-row-${a}`}>
              <td className="w-[46%] py-2 pr-3">{t(COMBO_LABEL[a])}</td>
              <td className="py-2">
                <span className="sc-keys">
                  <kbd className="kbd" data-testid={`sc-combo-${a}`}>{a === 'projection' ? globalLabel : modLabel}{bindings.combos[a].toUpperCase()}</kbd>
                  {isCap('combo', a)
                    ? <span className="sc-press" role="status" data-testid="sc-capturing">{t('sc.pressLetter')}</span>
                    : <button type="button" className="btn sc-btn" data-testid={`sc-change-${a}`} onClick={() => start({ kind: 'combo', action: a })}>{t('sc.change')}</button>}
                  {bindings.combos[a] !== DEFAULT_BINDINGS.combos[a] && (
                    <button type="button" className="sc-link" data-testid={`sc-reset-${a}`} onClick={() => void apply(resetCombo(bindings, a))}><Ic icon={RotateCcw} size={12} /> {t('sc.reset')}</button>
                  )}
                </span>
              </td>
            </tr>
          ))}
        </tbody></table>
        </div>
        </div>
        <div className="mt-3">
          <button type="button" className="btn" data-testid="sc-reset-all" disabled={isDefault} onClick={() => void apply(DEFAULT_BINDINGS)}><Ic icon={RotateCcw} /> {t('sc.resetAll')}</button>
        </div>
      </fieldset>
      <div role="alert" aria-live="polite" data-testid="sc-msg" className="mt-2 min-h-[20px] text-[13px]" style={{ color: msg ? (msg.ok ? 'var(--color-brand)' : 'var(--color-warn)') : undefined }}>{msg?.text}</div>
    </div>
  );
}
