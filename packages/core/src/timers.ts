/**
 * Cronómetros livres. O estado vive no servidor com tempo de relógio real (epoch ms), por isso
 * sobrevive a reinícios; os clientes recebem `elapsedMs` já calculado e só somam o tempo desde que
 * a mensagem chegou (não dependem de o relógio do telemóvel/tablet estar certo).
 */
export type TimerMode = 'down' | 'up';

export interface TimerRecord {
  id: string;
  label: string;
  mode: TimerMode;
  /** contagem decrescente: duração total; cronómetro: 0 */
  durationSeconds: number;
  running: boolean;
  /** quando a corrida atual começou (epoch ms); null se parado */
  startedAtMs: number | null;
  /** tempo acumulado em corridas anteriores (pausas) */
  accumulatedMs: number;
  /** a mostrar no ecrã de projeção (no máximo um) */
  projected: boolean;
}

export interface TimerReading {
  /** segundos mostrados: restantes (down) ou decorridos (up); negativo = excedido */
  seconds: number;
  overrun: boolean;
  /** contagem decrescente que chegou a zero */
  done: boolean;
}

export const MAX_TIMERS = 8;
export const MAX_TIMER_SECONDS = 24 * 3600;
export const TIMER_LABEL_MAX = 60;

export function timerElapsedMs(r: Pick<TimerRecord, 'running' | 'startedAtMs' | 'accumulatedMs'>, nowMs: number): number {
  const live = r.running && r.startedAtMs !== null ? Math.max(0, nowMs - r.startedAtMs) : 0;
  return Math.max(0, r.accumulatedMs + live);
}

/** `elapsedMs` já resolvido (servidor) → leitura para mostrar. */
export function timerReading(t: { mode: TimerMode; durationSeconds: number }, elapsedMs: number): TimerReading {
  const elapsed = Math.floor(Math.max(0, elapsedMs) / 1000);
  if (t.mode === 'up') return { seconds: elapsed, overrun: false, done: false };
  const remaining = t.durationSeconds - elapsed;
  return { seconds: remaining, overrun: remaining < 0, done: remaining <= 0 };
}

export function startTimer(r: TimerRecord, nowMs: number): TimerRecord {
  return r.running ? r : { ...r, running: true, startedAtMs: nowMs };
}
export function pauseTimer(r: TimerRecord, nowMs: number): TimerRecord {
  return r.running ? { ...r, running: false, startedAtMs: null, accumulatedMs: timerElapsedMs(r, nowMs) } : r;
}
export function resetTimer(r: TimerRecord): TimerRecord {
  return { ...r, running: false, startedAtMs: null, accumulatedMs: 0 };
}

/** "5", "5:00", "90" (=90 s não: sem dois pontos conta minutos), "1:30:00". Devolve segundos ou null. */
export function parseDuration(raw: string): number | null {
  const s = raw.trim();
  if (!/^\d{1,3}(:\d{1,2}){0,2}$/.test(s)) return null;
  const p = s.split(':').map(Number);
  let sec: number;
  if (p.length === 1) sec = p[0]! * 60;            // "5" → 5 minutos
  else if (p.length === 2) sec = p[0]! * 60 + p[1]!; // "5:30" → 5 min 30 s
  else sec = p[0]! * 3600 + p[1]! * 60 + p[2]!;     // "1:30:00"
  if ((p.length > 1 && p.slice(1).some((x) => x > 59)) || sec <= 0 || sec > MAX_TIMER_SECONDS) return null;
  return sec;
}

/** Leitura no cliente: `elapsedMs` veio do servidor em `receivedAtMs`; a correr, soma o que passou desde então. */
export function liveTimerReading(
  t: { mode: TimerMode; durationSeconds: number; running: boolean; elapsedMs: number },
  receivedAtMs: number, nowMs: number,
): TimerReading {
  const extra = t.running ? Math.max(0, nowMs - receivedAtMs) : 0;
  return timerReading(t, t.elapsedMs + extra);
}
