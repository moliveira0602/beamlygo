import { describe, expect, it } from 'vitest';
import { formatClock, parseStageLayout, STAGE_LAYOUTS, STAGE_LAYOUT_IDS, stageClock } from '../src/index';

const T0 = '2026-12-23T10:00:00.000Z';
const base = { serverTime: T0, receivedAtMs: 1_000_000, nowMs: 1_000_000, startedAt: T0, plannedSeconds: 600 };

describe('stageClock', () => {
  it('conta o decorrido e o restante a partir do servidor', () => {
    expect(stageClock({ ...base, nowMs: 1_000_000 + 90_000 })).toEqual({ elapsed: 90, remaining: 510, overrun: false });
  });
  it('corrige um relógio local desalinhado: usa só a diferença desde a receção', () => {
    // O relógio do tablet está horas adiantado, mas receivedAt/now são ambos locais.
    const skewed = { ...base, receivedAtMs: 9_999_999_000, nowMs: 9_999_999_000 + 30_000 };
    expect(stageClock(skewed)).toMatchObject({ elapsed: 30, remaining: 570 });
  });
  it('o momento começou antes da última mensagem do servidor', () => {
    const c = stageClock({ ...base, startedAt: '2026-12-23T09:58:00.000Z', nowMs: 1_000_000 + 5_000 });
    expect(c.elapsed).toBe(125);
  });
  it('excedido: restante negativo e overrun', () => {
    expect(stageClock({ ...base, nowMs: 1_000_000 + 605_000 })).toEqual({ elapsed: 605, remaining: -5, overrun: true });
  });
  it('sem duração prevista nunca inventa um restante', () => {
    expect(stageClock({ ...base, plannedSeconds: 0, nowMs: 1_000_000 + 10_000 })).toEqual({ elapsed: 10, remaining: null, overrun: false });
  });
  it('início desconhecido (após reinício) ou datas inválidas: tudo null, sem NaN', () => {
    expect(stageClock({ ...base, startedAt: null })).toEqual({ elapsed: null, remaining: null, overrun: false });
    expect(stageClock({ ...base, serverTime: 'lixo' })).toEqual({ elapsed: null, remaining: null, overrun: false });
    expect(stageClock({ ...base, startedAt: 'lixo' })).toEqual({ elapsed: null, remaining: null, overrun: false });
  });
  it('um início "no futuro" (desfasamento) não dá tempo negativo', () => {
    expect(stageClock({ ...base, startedAt: '2026-12-23T10:00:05.000Z' }).elapsed).toBe(0);
  });
});

describe('formatClock', () => {
  it('formata minutos, horas e negativos', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(75)).toBe('1:15');
    expect(formatClock(3725)).toBe('1:02:05');
    expect(formatClock(-5)).toBe('-0:05');
    expect(formatClock(59.9)).toBe('0:59');
  });
});

describe('layouts do palco', () => {
  it('há cinco layouts e todos mostram sempre a letra atual (currentShare > 0)', () => {
    expect(STAGE_LAYOUT_IDS.sort()).toEqual(['clock', 'musician', 'pastor', 'presenter', 'worship']);
    for (const id of STAGE_LAYOUT_IDS) expect(STAGE_LAYOUTS[id].currentShare).toBeGreaterThan(0.4);
  });
  it('os músicos não veem cronómetro nem relógio (sem distração); o pastor vê o tempo', () => {
    expect(STAGE_LAYOUTS.musician).toMatchObject({ showTimer: false, showClock: false, showNext: true });
    expect(STAGE_LAYOUTS.pastor).toMatchObject({ showTimer: true, showClock: true });
  });
  it('layout desconhecido volta a "presenter"', () => {
    expect(parseStageLayout('pastor')).toBe('pastor');
    expect(parseStageLayout('xx')).toBe('presenter');
    expect(parseStageLayout(null)).toBe('presenter');
    expect(parseStageLayout(undefined)).toBe('presenter');
  });
});
