import type { Command, LiveState, ReadyItem, ReadyReport, SafeStatus, SlideRef } from '@beamly/protocol';

/** Lista ordenada dos slides atuais do culto carregado (id + revisão corrente). */
export type OrderedSlides = ReadonlyArray<{ id: string; rev: number }>;

export type CommandResult =
  | { ok: true; state: LiveState; changed: boolean }
  | { ok: false; code: 'no_service' | 'unknown_slide' | 'end_of_service' | 'start_of_service' | 'no_preview' | 'no_recovery' | 'recovery_pending' | 'not_a_live_command'; state: LiveState };

const RECOVERY_ALLOWED: ReadonlyArray<Command['type']> = ['live.resume', 'live.discard', 'service.load', 'preview.select', 'live.direct'];

/**
 * Máquina de estados do ao-vivo. Pura e determinística: não toca em BD nem em relógio.
 * Regras-chave (testadas):
 *  - `live` guarda (slideId, rev): editar um slide cria nova revisão e NÃO altera o que está no ar.
 *  - Em modo normal, selecionar só muda o Preview; `live.take` confirma.
 *  - Com recuperação pendente, o Display fica em preto até `resume`/`discard`.
 */
export function applyCommand(state: LiveState, cmd: Command, slides: OrderedSlides): CommandResult {
  if (state.recovery && !RECOVERY_ALLOWED.includes(cmd.type)) {
    return { ok: false, code: 'recovery_pending', state };
  }
  const refOf = (id: string): SlideRef | null => {
    const s = slides.find((x) => x.id === id);
    return s ? { slideId: s.id, rev: s.rev } : null;
  };
  const indexOf = (ref: SlideRef | null): number => (ref ? slides.findIndex((s) => s.id === ref.slideId) : -1);
  const commit = (patch: Partial<LiveState>): CommandResult => {
    const next: LiveState = { ...state, ...patch, seq: state.seq + 1 };
    return { ok: true, state: next, changed: true };
  };

  switch (cmd.type) {
    case 'service.load': {
      const first = slides[0] ? { slideId: slides[0].id, rev: slides[0].rev } : null;
      return commit({ serviceId: cmd.serviceId, preview: first, live: null, blank: false, recovery: null, overlay: null });
    }
    case 'preview.select': {
      if (!state.serviceId) return { ok: false, code: 'no_service', state };
      const ref = refOf(cmd.slideId);
      if (!ref) return { ok: false, code: 'unknown_slide', state };
      return state.direct && !state.recovery
        ? commit({ preview: ref, live: ref, blank: false, overlay: null })
        : commit({ preview: ref });
    }
    case 'live.take': {
      if (!state.preview) return { ok: false, code: 'no_preview', state };
      // O Preview pode ter ficado numa revisão antiga; ao confirmar, usa a revisão corrente.
      const fresh = refOf(state.preview.slideId) ?? state.preview;
      return commit({ preview: fresh, live: fresh, blank: false, overlay: null });
    }
    case 'live.goto': {
      if (!state.serviceId) return { ok: false, code: 'no_service', state };
      const ref = refOf(cmd.slideId);
      if (!ref) return { ok: false, code: 'unknown_slide', state };
      return commit({ preview: ref, live: ref, blank: false, overlay: null });
    }
    case 'live.next':
    case 'live.prev': {
      if (!state.serviceId) return { ok: false, code: 'no_service', state };
      const forward = cmd.type === 'live.next';
      // Sem nada no ar, "próximo" parte do Preview (primeiro Take); "anterior" falha.
      const cur = state.live ?? null;
      let target: number;
      if (cur) target = indexOf(cur) + (forward ? 1 : -1);
      else if (forward && state.preview) target = indexOf(state.preview);
      else target = forward ? 0 : -1;
      if (target < 0) return { ok: false, code: 'start_of_service', state };
      if (target >= slides.length) return { ok: false, code: 'end_of_service', state };
      const s = slides[target]!;
      const ref = { slideId: s.id, rev: s.rev };
      return commit({ preview: ref, live: ref, blank: false, overlay: null });
    }
    case 'live.blank':
      return commit({ blank: cmd.on ?? !state.blank });
    case 'live.direct':
      return commit({ direct: cmd.on });
    case 'live.resume': {
      if (!state.recovery) return { ok: false, code: 'no_recovery', state };
      return commit({ live: state.recovery, preview: state.recovery, recovery: null, blank: false, overlay: null });
    }
    case 'live.discard': {
      if (!state.recovery) return { ok: false, code: 'no_recovery', state };
      return commit({ recovery: null, live: null, overlay: null });
    }
    case 'live.stop':
      return commit({ live: null, blank: false, overlay: null });
    case 'overlay.show':
      // Extra culto: projeta por cima sem mexer em `live` (o programa continua onde estava). Não precisa de culto carregado.
      return commit({ overlay: { id: `extra-${state.seq + 1}`, content: cmd.content }, blank: false });
    case 'overlay.clear':
      return state.overlay ? commit({ overlay: null }) : { ok: true, state, changed: false };
    // Cronómetros não mexem no estado do ar: o servidor trata-os antes de chegar aqui (ver LiveService.execute).
    case 'timer.start':
    case 'timer.pause':
    case 'timer.reset':
      return { ok: false, code: 'not_a_live_command', state };
  }
}

/** Estado a usar ao arrancar o servidor: se havia algo no ar, exige confirmação antes de o repor. */
export function stateForRecovery(saved: LiveState): LiveState {
  const wasLive = saved.live;
  return {
    ...saved,
    seq: saved.seq + 1,
    live: null,
    blank: false,
    overlay: null, // o extra não é retomado: após uma falha só se oferece retomar o programa
    recovery: wasLive ?? saved.recovery,
  };
}

// ───────────── Ready Check (puro) ─────────────
export type MediaState = 'ok' | 'missing' | 'corrupt' | 'unregistered';

export interface ReadinessInput {
  slides: ReadonlyArray<{ id: string; text: string; mediaId: string | null }>;
  media: Readonly<Record<string, MediaState>>;
  diskFreeBytes: number | null;
  dbOk: boolean;
  /** ligações de Display ativas no servidor local */
  displayClients: number;
  recoveryPending: boolean;
  onAir: boolean;
  remoteEnabled: boolean;
  remoteClients: number;
  deep: boolean;
}

export const READY_LIMITS = { diskCriticalBytes: 500 * 1024 ** 2, diskAttentionBytes: 5 * 1024 ** 3, longChars: 450, longLines: 14 } as const;

const gb = (n: number) => Math.round((n / 1024 ** 3) * 10) / 10;
const RANK = { critical: 0, attention: 1, info: 2, ok: 3 } as const;

/**
 * Avalia se o culto está pronto. Só inspeciona o que existe hoje (slides, media local, disco, BD,
 * Display ligado). NÃO inspeciona licença, fontes nem traduções bíblicas — ainda não existem.
 * A deteção de "texto longo" é heurística; o overflow real vê-se no Preview.
 */
export function evaluateReadiness(i: ReadinessInput): Omit<ReadyReport, 'checkedAt'> {
  const items: ReadyItem[] = [];
  const add = (code: string, severity: ReadyItem['severity'], params?: ReadyItem['params'], slideIds?: string[]) =>
    items.push({ code, severity, ...(params ? { params } : {}), ...(slideIds?.length ? { slideIds } : {}) });

  if (i.slides.length === 0) add('no_slides', 'critical');
  else add('slides_ok', 'ok', { n: i.slides.length });

  const empty = i.slides.filter((s) => s.text.trim() === '').map((s) => s.id);
  if (empty.length) add('slide_empty', 'attention', { n: empty.length }, empty);

  const long = i.slides.filter((s) => s.text.length > READY_LIMITS.longChars || s.text.split('\n').length > READY_LIMITS.longLines).map((s) => s.id);
  if (long.length) add('slide_long', 'attention', { n: long.length }, long);

  const withMedia = i.slides.filter((s) => s.mediaId);
  const bad = (state: MediaState[]) => withMedia.filter((s) => state.includes(i.media[s.mediaId!] ?? 'missing')).map((s) => s.id);
  const missing = bad(['missing', 'unregistered']);
  const corrupt = bad(['corrupt']);
  if (missing.length) add('media_missing', 'critical', { n: missing.length }, missing);
  if (corrupt.length) add('media_corrupt', 'critical', { n: corrupt.length }, corrupt);
  if (withMedia.length && !missing.length && !corrupt.length) add(i.deep ? 'media_ok_deep' : 'media_ok', 'ok', { n: new Set(withMedia.map((s) => s.mediaId)).size });

  if (i.diskFreeBytes !== null) {
    if (i.diskFreeBytes < READY_LIMITS.diskCriticalBytes) add('disk_low', 'critical', { gb: gb(i.diskFreeBytes) });
    else if (i.diskFreeBytes < READY_LIMITS.diskAttentionBytes) add('disk_low', 'attention', { gb: gb(i.diskFreeBytes) });
    else add('disk_ok', 'ok', { gb: gb(i.diskFreeBytes) });
  }

  add(i.dbOk ? 'db_ok' : 'db_bad', i.dbOk ? 'ok' : 'critical');

  if (i.recoveryPending) add('recovery_pending', 'critical');
  if (i.displayClients === 0) add('no_display', 'critical');
  else add('display_ok', 'ok', { n: i.displayClients });

  if (i.remoteEnabled) add('remote_on', 'info', { n: i.remoteClients });
  if (i.onAir) add('on_air', 'info');

  items.sort((a, b) => RANK[a.severity] - RANK[b.severity]);
  const status = items.some((x) => x.severity === 'critical') ? 'critical' : items.some((x) => x.severity === 'attention') ? 'attention' : 'ready';
  return { status, items, deep: i.deep };
}

// ───────────── Safe Mode (puro) ─────────────
/**
 * Safe Mode está ativo se o operador o ligou OU se há conteúdo no ar. O "no ar" não se desliga à mão:
 * para voltar a poder apagar/configurar, limpa-se o ecrã (live.stop) — um gesto deliberado.
 */
export function safeStatus(manual: boolean, onAir: boolean): SafeStatus {
  return { manual, onAir, active: manual || onAir, reason: onAir ? 'on_air' : manual ? 'manual' : null };
}

/** Definições que continuam editáveis em Safe Mode (ajuste de margem em direto e posição da janela). */
export const SAFE_EDITABLE_SETTINGS: ReadonlySet<string> = new Set(['display.safeMargin', 'app.windowBounds']);

// ───────────── Quick Find (pesquisa pura) ─────────────
export type SearchKind = 'service' | 'slide' | 'song' | 'verse' | 'topic' | 'notice' | 'media' | 'action' | 'view';

export interface SearchDoc {
  id: string;
  kind: SearchKind;
  title: string;
  /** texto pesquisável secundário (letra, texto do slide…) */
  body?: string;
}
export interface SearchHit<T extends SearchDoc = SearchDoc> {
  doc: T;
  score: number;
  /** pedaço do corpo à volta do primeiro termo encontrado (só se o corpo contribuiu e o título não chegou) */
  snippet: string | null;
}

interface Norm { text: string; /** índice no texto original de cada caractere normalizado */ map: number[] }

/** minúsculas, sem acentos (NFD sem marcas); guarda a correspondência de índices para recortar excertos do original. */
function normalize(s: string): Norm {
  let text = ''; const map: number[] = [];
  let i = 0;
  for (const ch of s) {
    const n = ch.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    for (const c of n) { text += /\s/.test(c) ? ' ' : c; map.push(i); }
    i += ch.length;
  }
  return { text, map };
}
export const normalizeText = (s: string): string => normalize(s).text.replace(/\s+/g, ' ').trim();

const wordStarts = (t: string): number[] => { const r: number[] = []; for (let i = 0; i < t.length; i++) if (t[i] !== ' ' && (i === 0 || t[i - 1] === ' ' || /[^a-z0-9]/.test(t[i - 1]!))) r.push(i); return r; };

/**
 * Procura por todas as palavras da consulta (E). Título pesa mais que corpo; início de palavra mais
 * que meio de palavra. Funciona só com dados locais. Consulta vazia ⇒ nada.
 */
export function searchDocs<T extends SearchDoc>(docs: readonly T[], query: string, limit = 30): SearchHit<T>[] {
  const q = normalizeText(query);
  if (!q) return [];
  const tokens = q.split(' ');
  const hits: SearchHit<T>[] = [];
  for (const doc of docs) {
    const title = normalize(doc.title).text;
    const bodyN = doc.body ? normalize(doc.body) : null;
    const ts = wordStarts(title);
    const bs = bodyN ? wordStarts(bodyN.text) : [];
    let score = 0; let bodyAt = -1; let ok = true; let titleAll = true;
    for (const tok of tokens) {
      let best = 0; let inTitle = false;
      const ti = title.indexOf(tok);
      if (ti >= 0) {
        const atWord = ts.includes(ti) || ts.some((s) => title.startsWith(tok, s));
        const exact = ts.some((s) => title.startsWith(tok, s) && (title[s + tok.length] === undefined || title[s + tok.length] === ' '));
        best = exact ? 110 : atWord ? 100 : 60;
        if (ti === 0) best += 20;
        inTitle = true;
      } else if (bodyN) {
        const bi = bodyN.text.indexOf(tok);
        if (bi >= 0) { best = bs.includes(bi) ? 40 : 20; if (bodyAt < 0) bodyAt = bi; }
      }
      if (best === 0) { ok = false; break; }
      if (!inTitle) titleAll = false;
      score += best;
    }
    if (!ok) continue;
    if (title.startsWith(q)) score += 50;
    else if (title.includes(q)) score += 25;
    if (bodyN && tokens.length > 1 && bodyN.text.includes(q)) score += 30; // fragmento contíguo da letra
    score -= Math.min(title.length, 80) / 100; // desempate: títulos mais curtos primeiro
    let snippet: string | null = null;
    if (!titleAll && bodyN && bodyAt >= 0) {
      const o = doc.body!;
      const from = Math.max(0, (bodyN.map[bodyAt] ?? 0) - 24);
      const to = Math.min(o.length, (bodyN.map[Math.min(bodyAt + q.length, bodyN.map.length - 1)] ?? o.length) + 40);
      snippet = (from > 0 ? '…' : '') + o.slice(from, to).replace(/\s+/g, ' ').trim() + (to < o.length ? '…' : '');
    }
    hits.push({ doc, score, snippet });
  }
  hits.sort((a, b) => b.score - a.score || a.doc.title.localeCompare(b.doc.title));
  return hits.slice(0, limit);
}

// ───────────── Beamly Flow (puro) ─────────────
export type MomentView = 'pending' | 'prepared' | 'in_progress' | 'done' | 'skipped';

/**
 * Estado mostrado de um momento. "Em curso" deriva de haver um slide dele no ar (nunca é guardado,
 * por isso não pode ficar preso se a app fechar). Um momento ignorado continua a mostrar-se ignorado
 * mesmo que o operador passe por ele de improviso: a decisão dele não é desfeita em silêncio.
 */
export function momentView(state: 'pending' | 'prepared' | 'done' | 'skipped', hasLiveSlide: boolean): MomentView {
  if (hasLiveSlide && state !== 'skipped') return 'in_progress';
  return state;
}

/** Duração prevista total, só dos momentos não ignorados. */
export function plannedTotalSeconds(moments: ReadonlyArray<{ plannedSeconds: number; state: string }>): number {
  return moments.filter((m) => m.state !== 'skipped').reduce((a, m) => a + m.plannedSeconds, 0);
}

/**
 * Ao sair de um momento para OUTRO, o momento de onde se saiu fica "concluído" — a menos que já esteja
 * concluído ou tenha sido ignorado. Sair para "sem momento" (ou parar o ecrã) não conclui nada.
 */
export function momentToCompleteOnLeave(prevMomentId: string | null, nextMomentId: string | null, prevState: string | undefined): string | null {
  if (!prevMomentId || !nextMomentId || prevMomentId === nextMomentId) return null;
  return prevState === 'pending' || prevState === 'prepared' ? prevMomentId : null;
}

// ───────────── Beamly Stage (lógica pura do monitor de palco) ─────────────
export type StageLayoutId = 'pastor' | 'worship' | 'musician' | 'presenter' | 'clock';
/** nome com que a app regista as janelas de palco deste computador */
export const LOCAL_STAGE_NAME = 'Palco (local)';
export interface StageLayout {
  id: StageLayoutId;
  showNext: boolean; showMoment: boolean; showTimer: boolean; showClock: boolean; showNote: boolean; showNextMoment: boolean;
  /** fração da altura reservada ao texto atual (o resto vai para o próximo/estado) */
  currentShare: number;
}
export const STAGE_LAYOUTS: Record<StageLayoutId, StageLayout> = {
  // Pastor: tempo e o que vem a seguir; letra grande mas sem "próximo" a competir.
  pastor: { id: 'pastor', showNext: false, showMoment: true, showTimer: true, showClock: true, showNote: true, showNextMoment: true, currentShare: 0.62 },
  // Líder de louvor: letra atual + próxima, nota (tom/bpm), momento.
  worship: { id: 'worship', showNext: true, showMoment: true, showTimer: false, showClock: false, showNote: true, showNextMoment: false, currentShare: 0.55 },
  // Músicos: só letra atual + próxima + nota (acordes/tom). Sem distrações.
  musician: { id: 'musician', showNext: true, showMoment: false, showTimer: false, showClock: false, showNote: true, showNextMoment: false, currentShare: 0.6 },
  // Só o relógio e as contagens (um ecrã virado para quem está no púlpito).
  clock: { id: 'clock', showNext: false, showMoment: true, showTimer: true, showClock: true, showNote: false, showNextMoment: false, currentShare: 1 },
  // Apresentador: visão geral (tudo).
  presenter: { id: 'presenter', showNext: true, showMoment: true, showTimer: true, showClock: true, showNote: true, showNextMoment: true, currentShare: 0.5 },
};
export const STAGE_LAYOUT_IDS = Object.keys(STAGE_LAYOUTS) as StageLayoutId[];
/** Valor desconhecido/ausente → "presenter" (nunca falha nem esconde a letra). */
export function parseStageLayout(v: string | null | undefined): StageLayoutId {
  return (STAGE_LAYOUT_IDS as string[]).includes(v ?? '') ? (v as StageLayoutId) : 'presenter';
}

export interface StageClockInput {
  /** `serverTime` da última StageView e o instante local em que chegou (corrige relógios desalinhados) */
  serverTime: string; receivedAtMs: number; nowMs: number;
  startedAt: string | null; plannedSeconds: number;
}
export interface StageClock {
  /** segundos desde que o momento entrou no ar (null = desconhecido, p.ex. após reinício) */
  elapsed: number | null;
  /** segundos que faltam face à duração prevista (null = sem duração prevista ou tempo desconhecido); negativo = excedido */
  remaining: number | null;
  overrun: boolean;
}
export function stageClock(i: StageClockInput): StageClock {
  const serverNow = Date.parse(i.serverTime) + (i.nowMs - i.receivedAtMs);
  const started = i.startedAt ? Date.parse(i.startedAt) : NaN;
  if (!Number.isFinite(serverNow) || !Number.isFinite(started)) return { elapsed: null, remaining: null, overrun: false };
  const elapsed = Math.max(0, Math.floor((serverNow - started) / 1000));
  if (i.plannedSeconds <= 0) return { elapsed, remaining: null, overrun: false };
  const remaining = i.plannedSeconds - elapsed;
  return { elapsed, remaining, overrun: remaining < 0 };
}
/** 75 → "1:15"; 3725 → "1:02:05"; negativo → "-0:05". */
export function formatClock(totalSeconds: number): string {
  const neg = totalSeconds < 0;
  const s = Math.abs(Math.trunc(totalSeconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const body = h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
  return neg ? `-${body}` : body;
}

export * from './bible';
export * from './sense';
export * from './chords';
export * from './songs';
export * from './pexels';
export * from './timers';
export * from './program';
export * from './song-pack';
