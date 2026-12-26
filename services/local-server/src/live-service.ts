import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import { applyCommand, findChords, outlinePages, stateForRecovery } from '@beamly/core';
import type { BeamlyDb } from '@beamly/database';
import { TimerStore } from './timers';
import type { Brand, Profile, SlideContent } from '@beamly/protocol';
import {
  ClientMessage, initialLiveState, PROTOCOL_VERSION, ROLE_COMMANDS,
  type Command, type LiveState, type Role, type ServerMessage, type Slide, type StageSlide, type StageView,
} from '@beamly/protocol';

interface Client { socket: WebSocket; role: Role; deviceId: string; viaLan: boolean; tokens: number; refilled: number; layout?: string; expiresAt: number }

/** Limite de comandos por ligação: rajada de 30, 15/s sustentado (protege contra toques em loop/abuso). */
const BURST = 30;
const REFILL_PER_SEC = 15;

/** Remove o que é só do operador/palco: nota privada e nota de palco. */
const stripNote = (s: Slide): Slide => ({ ...s, note: '', stageNote: '' });
const toStageSlide = (s: Slide): StageSlide => ({ title: s.content.title, text: s.content.text, reference: s.content.reference, groupLabel: s.content.groupLabel });

export interface Outline { text: string; page: number }
const MAX_STAGE_MESSAGE = 240;

/**
 * Dono do estado ao vivo. O servidor local é a autoridade: a cloud nunca entra aqui.
 * Persiste cada alteração (estado + journal) numa transação.
 */
export class LiveService {
  private state: LiveState;
  /** chamado quando o slide no ar muda (nunca pode impedir a projeção: erros são engolidos) */
  onSlideChange: ((prev: string | null, next: string | null) => void) | null = null;
  /** true enquanto a instalação não estiver ativada: prepara-se tudo, mas nada vai para o ar. */
  locked: () => false | 'not_activated' | 'access_blocked' = () => false;
  private readonly clients = new Set<Client>();
  private readonly seen = new Map<string, true>(); // idempotência de comandos (LRU simples)
  /** Momento no ar desde quando (só em memória: após reinício fica desconhecido, nunca inventado). */
  private readonly momentStarted = new Map<string, string>();
  private lastMomentId: string | null = null;
  /** Mensagem silenciosa para o palco. Efémera de propósito e fora do LiveState: nunca chega ao Display. */
  private stageMessage: { id: string; text: string } | null = null;

  readonly timers: TimerStore;

  constructor(private readonly db: BeamlyDb, private readonly serverVersion: string) {
    this.timers = new TimerStore(db);
    const saved = db.loadLiveState() ?? initialLiveState();
    this.state = stateForRecovery(saved);
    db.tx(() => {
      db.saveLiveState(this.state);
      db.appendLiveEvent('startup', { recovery: this.state.recovery });
    });
  }

  get current(): LiveState { return this.state; }

  private orderedSlides() {
    return this.state.serviceId ? this.db.listSlides(this.state.serviceId).map((s) => ({ id: s.id, rev: s.rev })) : [];
  }

  /** Mensagem de estado adaptada ao papel: notas e preview só para quem tem direito. */
  buildState(role: Role): ServerMessage {
    const st = this.state;
    const live = st.live ? this.db.getSlideRevision(st.live.slideId, st.live.rev) : null;
    const prof = this.db.getSetting<Profile | null>('profile', null);
    const brand: Brand | null = prof ? { name: prof.name, logo: prof.logo, logoOnSlides: prof.logoOnSlides, kind: prof.kind ?? 'church', bible: prof.kind !== 'event' || !!prof.showBible } : null;
    const base = { v: PROTOCOL_VERSION, type: 'state' as const, state: st, brand };
    // Extra culto: o que o público vê é o extra, se houver; `state.live` continua a ser o slide do programa.
    const liveSlide = st.overlay ? { id: st.overlay.id, rev: 1, content: st.overlay.content } : live ? { id: live.id, rev: live.rev, content: live.content } : null;
    if (role === 'operator') {
      return {
        ...base, liveSlide,
        previewSlide: st.preview ? this.db.getSlideRevision(st.preview.slideId, st.preview.rev) : null,
        recoverySlide: st.recovery ? this.db.getSlideRevision(st.recovery.slideId, st.recovery.rev) : null,
      };
    }
    if (role === 'remote') {
      const p = st.preview ? this.db.getSlideRevision(st.preview.slideId, st.preview.rev) : null;
      return { ...base, liveSlide, previewSlide: p ? stripNote(p) : null, recoverySlide: null };
    }
    // display, stage, viewer: só o que é público; nada de preview, recuperação ou notas.
    const publicState: LiveState = { ...st, preview: null, recovery: null };
    return { ...base, state: publicState, liveSlide, previewSlide: null, recoverySlide: null };
  }

  /** Vista do palco: o que o público vê continua visível (mesmo com o ecrã preto) + o que só o palco pode ver. */
  /** Fundo e tema do slide do programa que está no ar: um extra (Bíblia rápida) mantém o mesmo aspeto. */
  programLook(): Pick<SlideContent, 'backgroundMediaId' | 'backgroundKind' | 'themeId'> | null {
    const { live } = this.state;
    const slide = live ? this.db.getSlideRevision(live.slideId, live.rev) : null;
    if (!slide) return null;
    const { backgroundMediaId, backgroundKind, themeId } = slide.content;
    return { backgroundMediaId, backgroundKind, themeId };
  }

  /** Junta os acordes ao slide de um louvor, procurando as mesmas linhas na biblioteca. */
  private withChords(s: StageSlide): StageSlide {
    if (!s.groupLabel || !s.text) return s;
    for (const song of this.db.listSongs()) {
      if (song.title !== s.groupLabel) continue;
      const chords = findChords(s.text, song.sections);
      if (chords) return { ...s, chords, key: song.key };
    }
    return s;
  }

  outline(): { pages: string[]; page: number; text: string } {
    const o = this.db.getSetting<Outline | null>('outline', null);
    const pages = outlinePages(o?.text ?? '');
    return { pages, page: Math.max(0, Math.min(pages.length - 1, o?.page ?? 0)), text: o?.text ?? '' };
  }
  private outlineView(): StageView['outline'] {
    const { pages, page } = this.outline();
    return pages.length ? { page, total: pages.length, text: pages[page]!, next: pages[page + 1] ?? '' } : null;
  }
  /** Muda o texto ou a página do esboço e avisa o palco e o Studio. O ecrã do público não muda. */
  setOutline(next: Partial<Outline>) {
    const cur = this.outline();
    const text = next.text ?? cur.text;
    const total = outlinePages(text).length;
    const page = Math.max(0, Math.min(total - 1, next.page ?? (next.text === undefined ? cur.page : 0)));
    this.db.setSetting('outline', { text, page });
    this.broadcastStage();
    this.broadcastChanged('outline');
  }

  buildStage(): StageView {
    const st = this.state;
    const liveSlide = st.live ? this.db.getSlideRevision(st.live.slideId, st.live.rev) : null;
    const order = this.orderedSlides();
    const idx = st.live ? order.findIndex((o) => o.id === st.live!.slideId) : -1;
    const nextRef = idx >= 0 ? order[idx + 1] : (st.serviceId && !st.live ? order[0] : undefined);
    const nextSlide = nextRef ? this.db.getSlide(nextRef.id) : null;
    const moments = st.serviceId ? this.db.listMoments(st.serviceId) : [];
    const cur = liveSlide?.momentId ? moments.find((m) => m.id === liveSlide.momentId) ?? null : null;
    const after = cur ? moments[moments.findIndex((m) => m.id === cur.id) + 1] : undefined;
    return {
      outline: this.outlineView(),
      current: st.overlay ? { title: st.overlay.content.title, text: st.overlay.content.text, reference: st.overlay.content.reference, groupLabel: null } : liveSlide ? this.withChords(toStageSlide(liveSlide)) : null,
      next: nextSlide ? this.withChords(toStageSlide(nextSlide)) : null,
      blank: st.blank,
      moment: cur ? { title: cur.title, kind: cur.kind, responsible: cur.responsible, plannedSeconds: cur.plannedSeconds, startedAt: this.momentStarted.get(cur.id) ?? null } : null,
      nextMoment: after ? { title: after.title, kind: after.kind } : null,
      note: st.overlay ? '' : liveSlide?.stageNote ?? '',
      message: this.stageMessage,
      serverTime: new Date().toISOString(),
    };
  }

  /** Mensagem silenciosa do operador para os monitores de palco. `null`/vazio limpa. */
  setStageMessage(text: string | null) {
    const t = (text ?? '').trim().slice(0, MAX_STAGE_MESSAGE);
    this.stageMessage = t ? { id: randomUUID(), text: t } : null;
    this.broadcastStage();
  }
  get currentStageMessage() { return this.stageMessage; }

  /** Cronómetros por papel: operador, remote e palco veem todos; o Display só o que está projetado; o público nada. */
  private timersFor(role: Role): Extract<ServerMessage, { type: 'timers' }> | null {
    if (role === 'viewer') return null;
    const all = this.timers.dtos();
    return { v: PROTOCOL_VERSION, type: 'timers', timers: role === 'display' ? all.filter((t) => t.projected) : all };
  }
  broadcastTimers() {
    for (const c of this.clients) { const m = this.timersFor(c.role); if (m) this.send(c, m); }
  }

  broadcastStage() {
    for (const c of this.clients) if (c.role === 'stage') this.send(c, { v: PROTOCOL_VERSION, type: 'stage', view: this.buildStage() });
  }

  private trackMoment() {
    try {
      const slide = this.state.live ? this.db.getSlide(this.state.live.slideId) : null;
      const mid = slide?.momentId ?? null;
      if (mid && mid !== this.lastMomentId) this.momentStarted.set(mid, new Date().toISOString());
      if (mid) this.lastMomentId = mid; // sair para um slide sem momento e voltar não reinicia o relógio
    } catch { /* o palco nunca interrompe a projeção */ }
  }

  addClient(socket: WebSocket, role: Role, deviceId: string, viaLan = false, layout?: string, expiresAt: string | null = null) {
    // a escolha feita na Central vale mais do que o endereço com que o ecrã foi aberto
    const chosen = role === 'stage' ? this.stageLayouts()[deviceId] : undefined;
    const client: Client = { socket, role, deviceId, viaLan, tokens: BURST, refilled: Date.now(), layout: chosen ?? layout, expiresAt: expiresAt ? Date.parse(expiresAt) : Infinity };
    this.clients.add(client);
    this.send(client, { v: PROTOCOL_VERSION, type: 'hello', role, serverVersion: this.serverVersion });
    this.send(client, this.buildState(role));
    if (role === 'stage') this.send(client, { v: PROTOCOL_VERSION, type: 'stage', view: this.buildStage() });
    { const tm = this.timersFor(role); if (tm) this.send(client, tm); }
    if (chosen && chosen !== layout) this.send(client, { v: PROTOCOL_VERSION, type: 'layout', layout: chosen });
    // no encerramento o conjunto já está vazio: não se volta a tocar na base de dados
    const gone = () => { if (this.clients.delete(client) && role === 'stage') this.broadcastChanged('devices'); };
    socket.on('close', gone);
    socket.on('error', gone);
    if (role === 'stage') this.broadcastChanged('devices');
    socket.on('message', (raw, isBinary) => {
      if (isBinary) return;
      this.onMessage(client, raw.toString());
    });
    return client;
  }

  private stageLayouts() { return this.db.getSetting<Record<string, string>>('stage.layouts', {}); }

  /** O que um ecrã de palco está a mostrar (null: nunca se ligou nem lhe foi escolhido nada). */
  stageLayoutOf(deviceId: string): string | null {
    return this.stageLayouts()[deviceId] ?? [...this.clients].find((c) => c.deviceId === deviceId)?.layout ?? null;
  }

  setStageLayout(deviceId: string, layout: string) {
    this.db.setSetting('stage.layouts', { ...this.stageLayouts(), [deviceId]: layout });
    for (const c of this.clients) if (c.role === 'stage' && c.deviceId === deviceId) { c.layout = layout; this.send(c, { v: PROTOCOL_VERSION, type: 'layout', layout }); }
    this.broadcastChanged('devices');
  }

  /** Corta todas as ligações vindas da rede (ao desligar o Remote). */
  dropLan() { for (const c of this.clients) if (c.viaLan) this.drop(c, 4403, 'remote_disabled'); }

  /** Corta ligações de um dispositivo revogado. */
  dropDevice(deviceId: string) {
    for (const c of this.clients) if (c.deviceId === deviceId) this.drop(c, 4401, 'revoked');
  }

  /** Um aparelho não precisa de muitas ligações: ficam as mais recentes (as antigas costumam ser restos de recargas). */
  trimDevice(deviceId: string, keep: number) {
    const own = [...this.clients].filter((c) => c.deviceId === deviceId);
    for (const c of own.slice(0, Math.max(0, own.length - keep))) this.drop(c, 4429, 'too_many');
  }

  /** Sai já do conjunto: o close() demora, e até lá o cliente ainda pode enviar mensagens. */
  private drop(c: Client, code: number, reason: string) {
    this.clients.delete(c);
    c.socket.close(code, reason);
  }

  /** false se a ligação já foi cortada ou a sessão do dispositivo acabou (nesse caso corta-a). */
  private alive(c: Client): boolean {
    if (!this.clients.has(c)) return false;
    if (Date.now() < c.expiresAt) return true;
    this.drop(c, 4401, 'expired');
    return false;
  }

  /** Para o batimento do servidor: um ecrã parado também tem de sair quando a sessão acaba. */
  dropExpired() { for (const c of this.clients) this.alive(c); }

  /**
   * Após editar um slide que está em Preview, o Preview passa a apontar para a nova revisão.
   * NUNCA toca em `live`: o que está no ar só muda com Take explícito.
   */
  refreshPreview(slideId: string, rev: number) {
    if (this.state.preview?.slideId !== slideId || this.state.preview.rev === rev) return;
    this.state = { ...this.state, seq: this.state.seq + 1, preview: { slideId, rev } };
    this.db.saveLiveState(this.state);
    this.broadcastState();
  }

  get clientCount() { return this.clients.size; }
  countRole(role: Role) { return [...this.clients].filter((c) => c.role === role).length; }
  get lanClientCount() { return [...this.clients].filter((c) => c.viaLan).length; }

  /** Encerramento limpo: fecha todas as ligações para o servidor poder terminar. */
  closeAll() {
    for (const c of this.clients) c.socket.close(1001, 'server_closing');
    this.clients.clear();
  }
  connectedDeviceIds(): Set<string> { return new Set([...this.clients].map((c) => c.deviceId)); }

  private send(c: Client, msg: ServerMessage) {
    if (this.alive(c) && c.socket.readyState === c.socket.OPEN) c.socket.send(JSON.stringify(msg));
  }

  broadcastState() {
    this.trackMoment();
    for (const c of this.clients) this.send(c, this.buildState(c.role));
    this.broadcastStage();
  }

  broadcastChanged(what: Extract<ServerMessage, { type: 'changed' }>['what'], serviceId?: string) {
    const msg: ServerMessage = { v: PROTOCOL_VERSION, type: 'changed', what, ...(serviceId ? { serviceId } : {}) };
    for (const c of this.clients) if (c.role === 'operator' || c.role === 'remote') this.send(c, msg);
    this.broadcastStage(); // edição de slide/momento/nota de palco reflete-se logo no palco
  }

  private onMessage(client: Client, raw: string) {
    if (!this.alive(client)) return;
    let json: unknown;
    try { json = JSON.parse(raw); } catch { return; }
    const parsed = ClientMessage.safeParse(json);
    if (!parsed.success) {
      const id = typeof (json as { id?: unknown })?.id === 'string' ? (json as { id: string }).id : 'unknown';
      return this.send(client, { v: PROTOCOL_VERSION, type: 'nack', id, code: 'bad_message', message: 'Mensagem inválida' });
    }
    const { id, command } = parsed.data;
    const nowMs = Date.now();
    client.tokens = Math.min(BURST, client.tokens + ((nowMs - client.refilled) / 1000) * REFILL_PER_SEC);
    client.refilled = nowMs;
    if (client.tokens < 1) return this.send(client, { v: PROTOCOL_VERSION, type: 'nack', id, code: 'rate_limited', message: 'rate_limited' });
    client.tokens -= 1;
    if (this.seen.has(id)) return this.send(client, { v: PROTOCOL_VERSION, type: 'ack', id, ok: true, duplicate: true });
    this.seen.set(id, true);
    if (this.seen.size > 500) this.seen.delete(this.seen.keys().next().value as string);

    const res = this.execute(client.role, command);
    if (res.ok) this.send(client, { v: PROTOCOL_VERSION, type: 'ack', id, ok: true });
    else this.send(client, { v: PROTOCOL_VERSION, type: 'nack', id, code: res.code, message: res.code });
  }

  /** Tira tudo do ecrã, sem passar pelo Safe Mode: só o bloqueio de acesso o usa. */
  shutOff(): void {
    this.state = { ...this.state, live: null, overlay: null, blank: false, recovery: null, seq: this.state.seq + 1 };
    this.db.tx(() => {
      this.db.saveLiveState(this.state);
      this.db.appendLiveEvent('access.blocked', {});
    });
    for (const t of this.timers.dtos()) if (t.projected) this.timers.project(t.id, false);
    this.broadcastState();
    this.broadcastTimers();
  }

  /** Executa um comando com verificação de permissão pelo papel (nunca só na UI). */
  execute(role: Role, command: Command): { ok: true } | { ok: false; code: string } {
    if (!ROLE_COMMANDS[role].includes(command.type)) return { ok: false, code: 'forbidden' };
    if (this.locked() === 'access_blocked') return { ok: false, code: 'access_blocked' };
    if (command.type === 'timer.start' || command.type === 'timer.pause' || command.type === 'timer.reset') {
      // Cronómetros não tocam no estado do ar: não passam pelo redutor nem pelo Safe Mode.
      const done = command.type === 'timer.start' ? this.timers.start(command.id) : command.type === 'timer.pause' ? this.timers.pause(command.id) : this.timers.reset(command.id);
      if (!done) return { ok: false, code: 'unknown_timer' };
      this.broadcastTimers();
      return { ok: true };
    }
    if (command.type === 'service.load' && !this.db.getService(command.serviceId)) return { ok: false, code: 'unknown_service' };

    // service.load usa os slides do culto novo; os restantes usam o culto carregado.
    const slides = command.type === 'service.load'
      ? this.db.listSlides(command.serviceId).map((s) => ({ id: s.id, rev: s.rev }))
      : this.orderedSlides();
    const result = applyCommand(this.state, command, slides);
    if (!result.ok) return { ok: false, code: result.code };
    const lock = (result.state.live || result.state.overlay) && this.locked();
    if (lock) return { ok: false, code: lock };

    this.db.tx(() => {
      this.db.saveLiveState(result.state);
      this.db.appendLiveEvent(command.type, command);
    });
    const prevSlide = this.state.live?.slideId ?? null;
    this.state = result.state;
    this.broadcastState();
    const nextSlide = this.state.live?.slideId ?? null;
    if (prevSlide !== nextSlide) { try { this.onSlideChange?.(prevSlide, nextSlide); } catch { /* o Flow nunca interrompe a projeção */ } }
    return { ok: true };
  }
}
