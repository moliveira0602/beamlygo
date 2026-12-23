import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BINDINGS, SHORTCUT_ACTIONS, actionForKey, addActionKey, checkActionKey, checkComboKey, keyLabel, normalizeKey,
  removeActionKey, resetAction, resolveBindings, setComboKey, primaryKeyLabel,
} from '../src/shortcuts';

describe('atalhos: valores por defeito', () => {
  it('mantêm o comportamento histórico', () => {
    const k = (key: string) => actionForKey({ key });
    expect(k('ArrowRight')).toBe('next'); expect(k(' ')).toBe('next'); expect(k('PageDown')).toBe('next');
    expect(k('ArrowLeft')).toBe('prev'); expect(k('PageUp')).toBe('prev');
    expect(k('Enter')).toBe('take'); expect(k('b')).toBe('blank'); expect(k('B')).toBe('blank'); expect(k('.')).toBe('blank');
    expect(k('ArrowUp')).toBe('selectUp'); expect(k('ArrowDown')).toBe('selectDown');
    expect(k('x')).toBeNull();
  });
  it('com Ctrl/⌘/Alt nunca dispara uma ação simples', () => {
    expect(actionForKey({ key: 'b', ctrlKey: true })).toBeNull();
    expect(actionForKey({ key: ' ', metaKey: true })).toBeNull();
    expect(actionForKey({ key: 'ArrowRight', altKey: true })).toBeNull();
  });
  it('não há teclas repetidas entre ações', () => {
    const all = SHORTCUT_ACTIONS.flatMap((a) => DEFAULT_BINDINGS.keys[a]);
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('atalhos: personalizar', () => {
  it('uma tecla nova passa a valer e a antiga deixa de valer', () => {
    let b = removeActionKey(addActionKey(DEFAULT_BINDINGS, 'next', 'n'), 'next', ' ');
    expect(actionForKey({ key: 'n' }, b)).toBe('next');
    expect(actionForKey({ key: 'N' }, b)).toBe('next'); // Shift+N é a mesma tecla
    expect(actionForKey({ key: ' ' }, b)).toBeNull();
    expect(actionForKey({ key: 'ArrowRight' }, b)).toBe('next'); // as outras continuam
    b = resetAction(b, 'next');
    expect(b.keys.next).toEqual(DEFAULT_BINDINGS.keys.next);
  });
  it('recusa conflitos (diz com que ação), Esc/Tab e teclas inválidas', () => {
    expect(checkActionKey(DEFAULT_BINDINGS, 'next', 'Enter')).toEqual({ ok: false, reason: 'conflict', with: 'take' });
    expect(checkActionKey(DEFAULT_BINDINGS, 'next', 'B')).toEqual({ ok: false, reason: 'conflict', with: 'blank' });
    expect(checkActionKey(DEFAULT_BINDINGS, 'next', 'Escape')).toMatchObject({ ok: false, reason: 'reserved' });
    expect(checkActionKey(DEFAULT_BINDINGS, 'next', 'Tab')).toMatchObject({ ok: false, reason: 'reserved' });
    for (const bad of ['Shift', 'Control', 'Meta', 'Alt', 'CapsLock', 'Dead', 'Unidentified', '']) expect(checkActionKey(DEFAULT_BINDINGS, 'next', bad), bad).toMatchObject({ ok: false, reason: 'invalid' });
    expect(checkActionKey(DEFAULT_BINDINGS, 'next', 'n')).toEqual({ ok: true });
    expect(checkActionKey(DEFAULT_BINDINGS, 'next', 'ArrowRight')).toEqual({ ok: true }); // a própria tecla não conflita consigo
    expect(checkActionKey(DEFAULT_BINDINGS, 'next', 'F7')).toEqual({ ok: true });
  });
  it('nunca deixa uma ação sem tecla', () => {
    const only = { ...DEFAULT_BINDINGS, keys: { ...DEFAULT_BINDINGS.keys, take: ['Enter'] } };
    expect(removeActionKey(only, 'take', 'Enter')).toBe(only);
  });
  it('combinações: letra/dígito, sem as do sistema, sem colidir entre si', () => {
    expect(checkComboKey(DEFAULT_BINDINGS, 'quickFind', 'j')).toEqual({ ok: true });
    expect(checkComboKey(DEFAULT_BINDINGS, 'quickFind', 'c')).toMatchObject({ ok: false, reason: 'reserved' });
    expect(checkComboKey(DEFAULT_BINDINGS, 'quickFind', 'b')).toEqual({ ok: false, reason: 'conflict', with: 'quickBible' });
    expect(checkComboKey(DEFAULT_BINDINGS, 'quickFind', '!')).toMatchObject({ ok: false, reason: 'invalid' });
    expect(checkComboKey(DEFAULT_BINDINGS, 'quickFind', 'Enter')).toMatchObject({ ok: false, reason: 'invalid' });
    // o global (com Alt) pode usar a mesma letra que um de Ctrl/⌘, e até as "reservadas"
    expect(checkComboKey(DEFAULT_BINDINGS, 'projection', 'k')).toEqual({ ok: true });
    expect(checkComboKey(DEFAULT_BINDINGS, 'projection', 'c')).toEqual({ ok: true });
    expect(setComboKey(DEFAULT_BINDINGS, 'quickFind', 'J').combos.quickFind).toBe('j');
  });
});

describe('atalhos: ler o que está guardado (nunca confiar)', () => {
  it('vazio, nulo ou lixo → valores por defeito', () => {
    for (const raw of [undefined, null, 5, 'x', [], {}, { keys: 3, combos: 'x' }]) expect(resolveBindings(raw)).toEqual(DEFAULT_BINDINGS);
  });
  it('mantém o válido e repõe o inválido', () => {
    const b = resolveBindings({ keys: { next: ['n', 'Escape', 'Tab', 'Shift', 42], prev: 'oops', take: [] }, combos: { quickFind: 'j', quickBible: 'c', projection: '#' } });
    expect(b.keys.next).toEqual(['n']);
    expect(b.keys.prev).toEqual(DEFAULT_BINDINGS.keys.prev);
    expect(b.keys.take).toEqual(DEFAULT_BINDINGS.keys.take);
    expect(b.combos).toEqual({ quickFind: 'j', quickBible: 'b', projection: 'p' });
  });
  it('tecla repetida entre ações: a primeira fica, a seguinte volta ao padrão; nunca sem tecla', () => {
    const b = resolveBindings({ keys: { next: ['x'], prev: ['x'] } });
    expect(b.keys.next).toEqual(['x']);
    expect(b.keys.prev).toEqual(DEFAULT_BINDINGS.keys.prev);
    for (const a of SHORTCUT_ACTIONS) expect(b.keys[a].length).toBeGreaterThan(0);
    const all = SHORTCUT_ACTIONS.flatMap((a) => b.keys[a]);
    expect(new Set(all).size).toBe(all.length);
  });
  it('quickFind e quickBible com a mesma letra: corrige', () => {
    const b = resolveBindings({ combos: { quickFind: 'j', quickBible: 'j' } });
    expect(b.combos.quickFind).toBe('j');
    expect(b.combos.quickBible).not.toBe('j');
  });
  it('limita o número de teclas por ação', () => {
    const b = resolveBindings({ keys: { next: ['1', '2', '3', '4', '5', '6', '7', '8', '9'] } });
    expect(b.keys.next.length).toBeLessThanOrEqual(6);
  });
});

describe('atalhos: texto das teclas', () => {
  it('legendas legíveis', () => {
    expect(keyLabel(' ')).toBe('Space'); expect(keyLabel('ArrowLeft')).toBe('←'); expect(keyLabel('PageDown')).toBe('PgDn');
    expect(keyLabel('b')).toBe('B'); expect(keyLabel('Enter')).toBe('Enter'); expect(normalizeKey('B')).toBe('b');
    expect(primaryKeyLabel(DEFAULT_BINDINGS, 'next')).toBe('Space');
    expect(primaryKeyLabel(DEFAULT_BINDINGS, 'prev')).toBe('←');
  });
});
