/** Mapa único de atalhos, partilhado pelo Studio e pelas janelas de projeção. */
export type ShortcutAction = 'next' | 'prev' | 'take' | 'blank' | 'selectUp' | 'selectDown';

export const SHORTCUT_KEYS: ReadonlyArray<{ action: ShortcutAction; keys: string[]; label: string }> = [
  { action: 'next', keys: ['ArrowRight', 'PageDown', ' '], label: '→ · PgDn · Space' },
  { action: 'prev', keys: ['ArrowLeft', 'PageUp'], label: '← · PgUp' },
  { action: 'take', keys: ['Enter'], label: 'Enter' },
  { action: 'blank', keys: ['b', 'B', '.'], label: 'B · .' },
  { action: 'selectUp', keys: ['ArrowUp'], label: '↑' },
  { action: 'selectDown', keys: ['ArrowDown'], label: '↓' },
];

export function actionForKey(e: { key: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean }): ShortcutAction | null {
  if (e.metaKey || e.ctrlKey || e.altKey) return null;
  return SHORTCUT_KEYS.find((s) => s.keys.includes(e.key))?.action ?? null;
}

/** Não capturar atalhos enquanto o utilizador escreve num campo de texto. */
export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el?.tagName) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}
