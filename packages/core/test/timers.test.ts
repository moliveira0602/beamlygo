import { describe, expect, it } from 'vitest';
import { liveTimerReading, parseDuration, pauseTimer, resetTimer, startTimer, timerElapsedMs, timerReading, type TimerRecord } from '../src/index';

const base: TimerRecord = { id: 'a', label: 'Pregação', mode: 'down', durationSeconds: 600, running: false, startedAtMs: null, accumulatedMs: 0, projected: false };

describe('cronómetros', () => {
  it('parado não avança; a correr soma o tempo; pausa guarda o acumulado', () => {
    expect(timerElapsedMs(base, 99_000)).toBe(0);
    const run = startTimer(base, 1_000);
    expect(timerElapsedMs(run, 31_000)).toBe(30_000);
    const paused = pauseTimer(run, 31_000);
    expect(paused).toMatchObject({ running: false, accumulatedMs: 30_000, startedAtMs: null });
    expect(timerElapsedMs(paused, 500_000)).toBe(30_000);
    expect(timerElapsedMs(startTimer(paused, 100_000), 110_000)).toBe(40_000);
  });
  it('iniciar a correr e pausar parado são idempotentes', () => {
    const run = startTimer(base, 1_000);
    expect(startTimer(run, 9_000)).toBe(run);
    expect(pauseTimer(base, 9_000)).toBe(base);
  });
  it('repor volta a zero e para', () => {
    expect(resetTimer(startTimer({ ...base, accumulatedMs: 5000 }, 1))).toMatchObject({ running: false, accumulatedMs: 0, startedAtMs: null });
  });
  it('contagem decrescente: restantes, zero e excedido', () => {
    expect(timerReading(base, 90_000)).toEqual({ seconds: 510, overrun: false, done: false });
    expect(timerReading(base, 600_000)).toEqual({ seconds: 0, overrun: false, done: true });
    expect(timerReading(base, 605_900)).toEqual({ seconds: -5, overrun: true, done: true });
  });
  it('cronómetro: conta para cima e nunca excede', () => {
    expect(timerReading({ mode: 'up', durationSeconds: 0 }, 75_400)).toEqual({ seconds: 75, overrun: false, done: false });
  });
  it('relógio que recua não dá tempo negativo', () => {
    expect(timerElapsedMs({ running: true, startedAtMs: 10_000, accumulatedMs: 0 }, 5_000)).toBe(0);
  });
  it('parseDuration: minutos, mm:ss e h:mm:ss; recusa lixo e limites', () => {
    expect(parseDuration('5')).toBe(300);
    expect(parseDuration('5:30')).toBe(330);
    expect(parseDuration('1:30:00')).toBe(5400);
    expect(parseDuration(' 45 ')).toBe(2700);
    for (const bad of ['', 'abc', '0', '0:00', '5:75', '-3', '1:2:3:4', '25:00:00', '99999']) expect(parseDuration(bad), bad).toBeNull();
  });
  it('leitura no cliente: parado não avança; a correr soma o tempo desde a receção', () => {
    const t = { mode: 'down' as const, durationSeconds: 60, elapsedMs: 10_000 };
    expect(liveTimerReading({ ...t, running: false }, 1000, 99_000).seconds).toBe(50);
    expect(liveTimerReading({ ...t, running: true }, 1000, 6_000).seconds).toBe(45);
    expect(liveTimerReading({ ...t, running: true }, 1000, 0).seconds).toBe(50); // relógio local atrasado não dá tempo negativo
  });
});
