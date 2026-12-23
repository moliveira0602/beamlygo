import { randomUUID } from 'node:crypto';
import {
  MAX_TIMERS, MAX_TIMER_SECONDS, TIMER_LABEL_MAX, pauseTimer, resetTimer, startTimer, timerElapsedMs,
  type TimerMode, type TimerRecord,
} from '@beamly/core';
import type { BeamlyDb } from '@beamly/database';
import type { TimerDto } from '@beamly/protocol';

const SETTING = 'timers.v1';

/** Cronómetros livres, guardados nas definições (sobrevivem a reinícios: o tempo é de relógio real). */
export class TimerStore {
  private items: TimerRecord[];
  constructor(private readonly db: BeamlyDb, private readonly now: () => number = Date.now) {
    const raw = db.getSetting<unknown>(SETTING, []);
    this.items = Array.isArray(raw) ? raw.filter(isRecord).slice(0, MAX_TIMERS) : [];
  }

  list(): TimerRecord[] { return this.items; }
  private save() { this.db.setSetting(SETTING, this.items); }
  private replace(id: string, fn: (r: TimerRecord) => TimerRecord): boolean {
    const i = this.items.findIndex((t) => t.id === id);
    if (i < 0) return false;
    this.items = this.items.map((t, j) => (j === i ? fn(t) : t));
    this.save();
    return true;
  }

  create(input: { label: string; mode: TimerMode; durationSeconds: number }): TimerRecord | 'limit' | 'invalid' {
    const label = input.label.trim().slice(0, TIMER_LABEL_MAX);
    if (!label) return 'invalid';
    if (input.mode === 'down' && !(input.durationSeconds > 0 && input.durationSeconds <= MAX_TIMER_SECONDS)) return 'invalid';
    if (this.items.length >= MAX_TIMERS) return 'limit';
    const rec: TimerRecord = {
      id: randomUUID(), label, mode: input.mode, durationSeconds: input.mode === 'down' ? Math.floor(input.durationSeconds) : 0,
      running: false, startedAtMs: null, accumulatedMs: 0, projected: false,
    };
    this.items = [...this.items, rec];
    this.save();
    return rec;
  }

  /** Editar o nome/duração reinicia a contagem (um relógio a meio com outra duração confundiria o palco). */
  update(id: string, patch: { label?: string; durationSeconds?: number }): boolean | 'invalid' {
    const label = patch.label === undefined ? undefined : patch.label.trim().slice(0, TIMER_LABEL_MAX);
    if (label === '') return 'invalid';
    const cur = this.items.find((t) => t.id === id);
    if (!cur) return false;
    if (patch.durationSeconds !== undefined && cur.mode === 'down' && !(patch.durationSeconds > 0 && patch.durationSeconds <= MAX_TIMER_SECONDS)) return 'invalid';
    return this.replace(id, (t) => {
      const next = { ...t, ...(label !== undefined ? { label } : {}) };
      if (patch.durationSeconds !== undefined && t.mode === 'down' && Math.floor(patch.durationSeconds) !== t.durationSeconds) {
        return resetTimer({ ...next, durationSeconds: Math.floor(patch.durationSeconds) });
      }
      return next;
    });
  }

  remove(id: string): boolean {
    const before = this.items.length;
    this.items = this.items.filter((t) => t.id !== id);
    if (this.items.length === before) return false;
    this.save();
    return true;
  }

  start(id: string) { return this.replace(id, (t) => startTimer(t, this.now())); }
  pause(id: string) { return this.replace(id, (t) => pauseTimer(t, this.now())); }
  reset(id: string) { return this.replace(id, (t) => resetTimer(t)); }

  /** No máximo um cronómetro no ecrã de projeção. */
  project(id: string, on: boolean): boolean {
    if (!this.items.some((t) => t.id === id)) return false;
    this.items = this.items.map((t) => ({ ...t, projected: t.id === id ? on : false }));
    this.save();
    return true;
  }

  dtos(): TimerDto[] {
    const now = this.now();
    return this.items.map((t) => ({
      id: t.id, label: t.label, mode: t.mode, durationSeconds: t.durationSeconds, running: t.running,
      elapsedMs: Math.floor(timerElapsedMs(t, now)), projected: t.projected,
    }));
  }
}

function isRecord(x: unknown): x is TimerRecord {
  const r = x as Partial<TimerRecord> | null;
  return !!r && typeof r.id === 'string' && typeof r.label === 'string' && (r.mode === 'down' || r.mode === 'up')
    && typeof r.durationSeconds === 'number' && typeof r.running === 'boolean' && typeof r.accumulatedMs === 'number'
    && (r.startedAtMs === null || typeof r.startedAtMs === 'number') && typeof r.projected === 'boolean';
}
