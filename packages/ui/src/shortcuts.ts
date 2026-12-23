/**
 * Atalhos de teclado, partilhados pelo Studio e pelas janelas de projeção.
 * São personalizáveis: cada ação tem uma ou mais teclas simples, e três atalhos gerais têm uma letra/dígito
 * configurável (Ctrl/⌘+letra, e o global Ctrl/⌘+Alt+letra). Sem React: o processo principal também importa isto.
 */
export type ShortcutAction = 'next' | 'prev' | 'take' | 'blank' | 'selectUp' | 'selectDown';
export type ComboAction = 'quickFind' | 'quickBible' | 'projection';

export const SHORTCUT_ACTIONS: readonly ShortcutAction[] = ['next', 'prev', 'take', 'blank', 'selectUp', 'selectDown'];
export const COMBO_ACTIONS: readonly ComboAction[] = ['quickFind', 'quickBible', 'projection'];

export interface Bindings {
  keys: Record<ShortcutAction, string[]>;
  combos: Record<ComboAction, string>;
}

export const DEFAULT_BINDINGS: Bindings = {
  keys: {
    next: [' ', 'ArrowRight', 'PageDown'], // a primeira é a que aparece nas dicas dos botões
    prev: ['ArrowLeft', 'PageUp'],
    take: ['Enter'],
    blank: ['b', '.'],
    selectUp: ['ArrowUp'],
    selectDown: ['ArrowDown'],
  },
  combos: { quickFind: 'k', quickBible: 'b', projection: 'p' },
};

/** Letras de Ctrl/⌘+letra que o sistema ou o campo de texto já usam (copiar, colar, fechar…). */
export const RESERVED_COMBO_KEYS: readonly string[] = ['a', 'c', 'v', 'x', 'z', 'y', 'q', 'w', 'm', 'h', 'r'];
const NAMED_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', 'Enter', ' ', 'Backspace', 'Delete',
  'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12'];

/** Letras ficam em minúsculas (Shift+B e B são a mesma tecla); teclas com nome ficam como o navegador as chama. */
export function normalizeKey(key: string): string { return key.length === 1 ? key.toLowerCase() : key; }

export type KeyCheck = { ok: true } | { ok: false; reason: 'reserved' | 'invalid' | 'conflict'; with?: ShortcutAction };

/** Uma tecla é válida para uma ação simples se for um carácter visível ou uma tecla com nome conhecida. Esc e Tab ficam reservadas. */
export function isValidActionKey(key: string): boolean {
  if (key === 'Escape' || key === 'Tab') return false;
  if (key === ' ') return true;
  if (key.length === 1) return !/\s/.test(key) && key.charCodeAt(0) >= 33;
  return NAMED_KEYS.includes(key);
}
export const isValidComboKey = (key: string): boolean => /^[a-z0-9]$/.test(key);

export function checkActionKey(b: Bindings, action: ShortcutAction, rawKey: string): KeyCheck {
  const key = normalizeKey(rawKey);
  if (key === 'Escape' || key === 'Tab') return { ok: false, reason: 'reserved' };
  if (!isValidActionKey(key)) return { ok: false, reason: 'invalid' };
  const other = SHORTCUT_ACTIONS.find((a) => a !== action && b.keys[a].includes(key));
  return other ? { ok: false, reason: 'conflict', with: other } : { ok: true };
}

export function checkComboKey(b: Bindings, action: ComboAction, rawKey: string): { ok: true } | { ok: false; reason: 'reserved' | 'invalid' | 'conflict'; with?: ComboAction } {
  const key = normalizeKey(rawKey);
  if (!isValidComboKey(key)) return { ok: false, reason: 'invalid' };
  // O atalho global (com Alt) quase não colide com nada; os de Ctrl/⌘+letra evitam as letras do sistema.
  if (action !== 'projection' && RESERVED_COMBO_KEYS.includes(key)) return { ok: false, reason: 'reserved' };
  const other = COMBO_ACTIONS.find((a) => a !== action && (a === 'projection') === (action === 'projection') && b.combos[a] === key);
  return other ? { ok: false, reason: 'conflict', with: other } : { ok: true };
}

export function addActionKey(b: Bindings, action: ShortcutAction, rawKey: string): Bindings {
  const key = normalizeKey(rawKey);
  if (b.keys[action].includes(key)) return b;
  return { ...b, keys: { ...b.keys, [action]: [...b.keys[action], key] } };
}
/** Cada ação fica sempre com pelo menos uma tecla (senão deixava de se poder operar essa ação). */
export function removeActionKey(b: Bindings, action: ShortcutAction, rawKey: string): Bindings {
  const key = normalizeKey(rawKey);
  const next = b.keys[action].filter((k) => k !== key);
  return next.length === 0 || next.length === b.keys[action].length ? b : { ...b, keys: { ...b.keys, [action]: next } };
}
export const setComboKey = (b: Bindings, action: ComboAction, rawKey: string): Bindings => ({ ...b, combos: { ...b.combos, [action]: normalizeKey(rawKey) } });
export const resetAction = (b: Bindings, action: ShortcutAction): Bindings => ({ ...b, keys: { ...b.keys, [action]: [...DEFAULT_BINDINGS.keys[action]] } });
export const resetCombo = (b: Bindings, action: ComboAction): Bindings => ({ ...b, combos: { ...b.combos, [action]: DEFAULT_BINDINGS.combos[action] } });

/**
 * Lê o valor guardado (nunca confiar nele): ignora o que não for válido, repõe o que faltar e, se duas ações
 * ficarem com a mesma tecla, a primeira (pela ordem das ações) fica com ela e as seguintes voltam ao padrão.
 */
export function resolveBindings(raw: unknown): Bindings {
  const src = (raw && typeof raw === 'object' ? raw : {}) as { keys?: Record<string, unknown>; combos?: Record<string, unknown> };
  const keys = {} as Record<ShortcutAction, string[]>;
  const taken = new Set<string>();
  for (const a of SHORTCUT_ACTIONS) {
    const list = Array.isArray(src.keys?.[a]) ? (src.keys![a] as unknown[]) : null;
    let ks = list ? [...new Set(list.filter((k): k is string => typeof k === 'string').map(normalizeKey).filter(isValidActionKey))].slice(0, 6) : [];
    ks = ks.filter((k) => !taken.has(k));
    if (ks.length === 0) ks = DEFAULT_BINDINGS.keys[a].filter((k) => !taken.has(k));
    if (ks.length === 0) ks = [...DEFAULT_BINDINGS.keys[a]]; // último recurso: nunca ficar sem tecla
    ks.forEach((k) => taken.add(k));
    keys[a] = ks;
  }
  const combos = { ...DEFAULT_BINDINGS.combos };
  for (const a of COMBO_ACTIONS) {
    const v = src.combos?.[a];
    if (typeof v === 'string' && isValidComboKey(normalizeKey(v)) && (a === 'projection' || !RESERVED_COMBO_KEYS.includes(normalizeKey(v)))) combos[a] = normalizeKey(v);
  }
  // quickFind e quickBible não podem partilhar a letra
  if (combos.quickFind === combos.quickBible) combos.quickBible = DEFAULT_BINDINGS.combos.quickBible === combos.quickFind ? 'j' : DEFAULT_BINDINGS.combos.quickBible;
  return { keys, combos };
}

export function actionForKey(
  e: { key: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean },
  bindings: Bindings = DEFAULT_BINDINGS,
): ShortcutAction | null {
  if (e.metaKey || e.ctrlKey || e.altKey) return null;
  const key = normalizeKey(e.key);
  return SHORTCUT_ACTIONS.find((a) => bindings.keys[a].includes(key)) ?? null;
}

/** Texto curto para mostrar numa tecla: " " → Space, setas → símbolos. */
export function keyLabel(key: string): string {
  switch (key) {
    case ' ': return 'Space';
    case 'ArrowLeft': return '←';
    case 'ArrowRight': return '→';
    case 'ArrowUp': return '↑';
    case 'ArrowDown': return '↓';
    case 'PageUp': return 'PgUp';
    case 'PageDown': return 'PgDn';
    default: return key.length === 1 ? key.toUpperCase() : key;
  }
}
/** Primeira tecla da ação, para as dicas nos botões. */
export const primaryKeyLabel = (b: Bindings, a: ShortcutAction): string => keyLabel(b.keys[a][0] ?? '');

/** Não capturar atalhos enquanto o utilizador escreve num campo de texto. */
export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el?.tagName) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}
