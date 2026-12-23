import { describe, expect, it } from 'vitest';
import { evaluateReadiness, READY_LIMITS, type ReadinessInput } from '../src/index';

const GB = 1024 ** 3;
const base = (over: Partial<ReadinessInput> = {}): ReadinessInput => ({
  slides: [{ id: 'a', text: 'Olá', mediaId: null }], media: {}, diskFreeBytes: 50 * GB, dbOk: true, displayClients: 1,
  recoveryPending: false, onAir: false, remoteEnabled: false, remoteClients: 0, deep: false, ...over,
});
const codes = (r: ReturnType<typeof evaluateReadiness>) => r.items.map((x) => `${x.severity}:${x.code}`);

describe('Ready Check (lógica pura)', () => {
  it('culto saudável está pronto', () => {
    const r = evaluateReadiness(base());
    expect(r.status).toBe('ready');
    expect(codes(r)).toEqual(expect.arrayContaining(['ok:slides_ok', 'ok:disk_ok', 'ok:db_ok', 'ok:display_ok']));
  });
  it('sem slides é crítico', () => expect(evaluateReadiness(base({ slides: [] })).status).toBe('critical'));
  it('sem Display ligado é crítico', () => {
    const r = evaluateReadiness(base({ displayClients: 0 }));
    expect(r.status).toBe('critical');
    expect(codes(r)).toContain('critical:no_display');
  });
  it('media em falta ou corrompida é crítica e indica os slides', () => {
    const slides = [{ id: 'a', text: 'x', mediaId: 'h1' }, { id: 'b', text: 'y', mediaId: 'h2' }, { id: 'c', text: 'z', mediaId: 'h3' }];
    const r = evaluateReadiness(base({ slides, media: { h1: 'missing', h2: 'corrupt', h3: 'ok' } }));
    expect(r.items.find((x) => x.code === 'media_missing')?.slideIds).toEqual(['a']);
    expect(r.items.find((x) => x.code === 'media_corrupt')?.slideIds).toEqual(['b']);
    expect(r.status).toBe('critical');
  });
  it('media desconhecida conta como em falta (nunca assume que existe)', () => {
    const r = evaluateReadiness(base({ slides: [{ id: 'a', text: 'x', mediaId: 'h9' }], media: {} }));
    expect(codes(r)).toContain('critical:media_missing');
  });
  it('media ok distingue verificação profunda', () => {
    const slides = [{ id: 'a', text: 'x', mediaId: 'h1' }];
    expect(codes(evaluateReadiness(base({ slides, media: { h1: 'ok' } })))).toContain('ok:media_ok');
    expect(codes(evaluateReadiness(base({ slides, media: { h1: 'ok' }, deep: true })))).toContain('ok:media_ok_deep');
  });
  it('disco: atenção < 5 GB, crítico < 500 MB', () => {
    expect(codes(evaluateReadiness(base({ diskFreeBytes: 2 * GB })))).toContain('attention:disk_low');
    expect(codes(evaluateReadiness(base({ diskFreeBytes: READY_LIMITS.diskCriticalBytes - 1 })))).toContain('critical:disk_low');
    expect(evaluateReadiness(base({ diskFreeBytes: null })).items.some((x) => x.code.startsWith('disk'))).toBe(false);
  });
  it('slides vazios e muito longos geram atenção', () => {
    const slides = [{ id: 'a', text: '  ', mediaId: null }, { id: 'b', text: 'x'.repeat(500), mediaId: null }, { id: 'c', text: Array(20).fill('l').join('\n'), mediaId: null }];
    const r = evaluateReadiness(base({ slides }));
    expect(r.items.find((x) => x.code === 'slide_empty')?.slideIds).toEqual(['a']);
    expect(r.items.find((x) => x.code === 'slide_long')?.slideIds).toEqual(['b', 'c']);
    expect(r.status).toBe('attention');
  });
  it('BD inválida e recuperação pendente são críticas', () => {
    expect(evaluateReadiness(base({ dbOk: false })).status).toBe('critical');
    expect(codes(evaluateReadiness(base({ recoveryPending: true })))).toContain('critical:recovery_pending');
  });
  it('itens ordenados: críticos primeiro; info não afeta o estado', () => {
    const r = evaluateReadiness(base({ displayClients: 0, onAir: true, remoteEnabled: true, remoteClients: 2 }));
    expect(r.items[0]!.severity).toBe('critical');
    const ok = evaluateReadiness(base({ onAir: true, remoteEnabled: true }));
    expect(ok.status).toBe('ready');
  });
});

import { SAFE_EDITABLE_SETTINGS, safeStatus } from '../src/index';
describe('Safe Mode (lógica pura)', () => {
  it('inativo sem manual nem conteúdo no ar', () => expect(safeStatus(false, false)).toEqual({ manual: false, onAir: false, active: false, reason: null }));
  it('manual ativa-o', () => expect(safeStatus(true, false)).toMatchObject({ active: true, reason: 'manual' }));
  it('conteúdo no ar ativa-o mesmo sem manual, e a razão é on_air', () => {
    expect(safeStatus(false, true)).toMatchObject({ active: true, reason: 'on_air' });
    expect(safeStatus(true, true).reason).toBe('on_air');
  });
  it('só margem e posição da janela são editáveis', () => expect([...SAFE_EDITABLE_SETTINGS].sort()).toEqual(['app.windowBounds', 'display.safeMargin']));
});

import { momentToCompleteOnLeave, momentView, plannedTotalSeconds } from '../src/index';
describe('Beamly Flow (lógica pura)', () => {
  it('em curso deriva de haver slide no ar; ignorado não é desfeito', () => {
    expect(momentView('pending', true)).toBe('in_progress');
    expect(momentView('prepared', true)).toBe('in_progress');
    expect(momentView('done', true)).toBe('in_progress');
    expect(momentView('skipped', true)).toBe('skipped');
    expect(momentView('pending', false)).toBe('pending');
    expect(momentView('done', false)).toBe('done');
  });
  it('duração total ignora momentos ignorados', () => {
    expect(plannedTotalSeconds([{ plannedSeconds: 300, state: 'pending' }, { plannedSeconds: 600, state: 'skipped' }, { plannedSeconds: 60, state: 'done' }])).toBe(360);
    expect(plannedTotalSeconds([])).toBe(0);
  });
  it('só conclui ao passar para outro momento e só se ainda não estava concluído/ignorado', () => {
    expect(momentToCompleteOnLeave('a', 'b', 'pending')).toBe('a');
    expect(momentToCompleteOnLeave('a', 'b', 'prepared')).toBe('a');
    expect(momentToCompleteOnLeave('a', 'b', 'done')).toBeNull();
    expect(momentToCompleteOnLeave('a', 'b', 'skipped')).toBeNull();
    expect(momentToCompleteOnLeave('a', 'a', 'pending')).toBeNull();      // mesmo momento
    expect(momentToCompleteOnLeave('a', null, 'pending')).toBeNull();     // para "sem momento"
    expect(momentToCompleteOnLeave(null, 'b', undefined)).toBeNull();     // veio de "sem momento"
  });
});
