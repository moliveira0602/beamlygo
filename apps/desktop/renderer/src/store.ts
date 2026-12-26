import { create } from 'zustand';
import { CATALOGS, detectLocale, translate, type Audience, type Locale, type MessageKey } from '@beamly/i18n';
import type { Command, LiveState, Moment, PublicSlide, ServerMessage, Brand, Service, Slide, Song, TimerDto } from '@beamly/protocol';
import { connect, type ConnStatus, type Connection } from '@beamly/ui';
import { safeStatus } from '@beamly/core';
import { DEFAULT_BINDINGS, resolveBindings, type Bindings } from '@beamly/ui/shortcuts';
import { activationApi, api, ApiError, type ActivationStatus, type DeviceInfo, type LibraryItem, type MediaRow } from './api';

export type View = 'services' | 'library' | 'bible' | 'media' | 'devices' | 'profile' | 'settings';
/** Modo de operação: controla a complexidade da interface (não é uma permissão). */
export type Mode = 'volunteer' | 'operator';
const loadMode = (): Mode => (localStorage.getItem('beamly.mode') === 'volunteer' ? 'volunteer' : 'operator');

interface Store {
  view: View;
  status: ConnStatus;
  live: LiveState | null;
  liveSlide: PublicSlide | null;
  previewSlide: Slide | null;
  recoverySlide: Slide | null;
  services: Service[];
  serviceId: string | null;
  slides: Slide[];
  moments: Moment[];
  library: LibraryItem[];
  songs: Song[];
  media: MediaRow[];
  devices: DeviceInfo[];
  /** cronómetros livres + o instante local em que chegaram (para somar o tempo desde então) */
  timers: TimerDto[];
  timersAt: number;
  /** atalhos de teclado (personalizáveis); o valor guardado é sempre validado ao ler */
  bindings: Bindings;
  locale: Locale;
  margin: number;
  /** muda quando o esboço muda no servidor */
  outlineTick: number;
  brand: Brand | null;
  toast: string | null;
  /** preferência manual do Safe Mode (o estado efetivo é manual OU conteúdo no ar: ver useSafe) */
  safeManual: boolean;
  quickFind: boolean;
  quickBible: boolean;
  mode: Mode;
  /** null enquanto não se sabe */
  activation: ActivationStatus | null;
  activationOpen: boolean;

  helpOpen: boolean;
  tourOpen: boolean;

  setHelpOpen(open: boolean): void;
  setTourOpen(open: boolean): void;
  setMode(m: Mode): void;
  setQuickFind(open: boolean): void;
  setQuickBible(open: boolean): void;
  setActivationOpen(open: boolean): void;
  setView(v: View): void;
  send(cmd: Command): void;
  init(): Promise<void>;
  openService(id: string): Promise<void>;
  refresh(what?: 'services' | 'slides' | 'library' | 'media' | 'devices' | 'safe' | 'moments' | 'bible' | 'songs' | 'outline' | 'activation'): Promise<void>;
  /** corre uma ação destrutiva; se o servidor a recusar por Safe Mode, avisa em vez de falhar em silêncio */
  guarded(fn: () => Promise<unknown>): Promise<boolean>;
  setLocale(l: Locale): Promise<void>;
  setMargin(m: number): Promise<void>;
  /** Guarda os atalhos. 'taken': o atalho global está ocupado por outra app; 'safe': Safe Mode ligado. */
  setBindings(b: Bindings): Promise<'ok' | 'safe' | 'taken' | 'error'>;
  notify(msg: string): void;
}

let conn: Connection | null = null;
const t0 = (l: Locale, a?: Audience) => (k: MessageKey, v?: Record<string, string | number>) => translate(l, k, v, a);

/** Props do logótipo para um palco. */
export const stageLogo = (b: Brand | null) => (b?.logo ? { hash: b.logo, onSlides: b.logoOnSlides } : null);

/** A Bíblia (separador, Bíblia rápida e Sense) só se esconde no modo evento. */
export const useBible = () => useStore((s) => s.brand?.bible ?? true);

export const useStore = create<Store>((set, get) => ({
  view: 'services', status: 'connecting', live: null, liveSlide: null, previewSlide: null, recoverySlide: null,
  services: [], serviceId: null, slides: [], moments: [], library: [], songs: [], media: [], devices: [], timers: [], timersAt: 0, bindings: DEFAULT_BINDINGS,
  locale: detectLocale(navigator.languages ?? [navigator.language]), margin: 0, outlineTick: 0, brand: null, toast: null, safeManual: false, quickFind: false, quickBible: false, mode: loadMode(), activation: null, activationOpen: false, helpOpen: false, tourOpen: false,

  setMode: (mode) => { localStorage.setItem('beamly.mode', mode); set(mode === 'volunteer' ? { mode, view: 'services', quickFind: false } : { mode }); },
  setView: (view) => set({ view }),
  setQuickFind: (quickFind) => set({ quickFind }),
  setQuickBible: (quickBible) => set({ quickBible }),
  setHelpOpen: (helpOpen) => set({ helpOpen }),
  setTourOpen: (tourOpen) => set({ tourOpen }),
  setActivationOpen: (activationOpen) => set({ activationOpen }),
  send: (cmd) => conn?.send(cmd),
  notify: (toast) => { set({ toast }); setTimeout(() => get().toast === toast && set({ toast: null }), 3500); },

  async init() {
    const saved = localStorage.getItem('beamly.locale') as Locale | null;
    if (saved && saved in CATALOGS) set({ locale: saved });
    try {
      const m = await api.getSetting<number>('display.safeMargin');
      if (typeof m.value === 'number') set({ margin: m.value });
      const l = await api.getSetting<Locale>('locale');
      if (l.value && l.value in CATALOGS) set({ locale: l.value });
      const sc = await api.getSetting<unknown>('shortcuts');
      if (sc.value) set({ bindings: resolveBindings(sc.value) });
    } catch { /* primeira execução */ }

    conn = connect({
      onStatus: (status) => set({ status }),
      onMessage: (msg: ServerMessage) => {
        if (msg.type === 'state') {
          const prevService = get().live?.serviceId;
          set({ live: msg.state, liveSlide: msg.liveSlide, previewSlide: msg.previewSlide, recoverySlide: msg.recoverySlide, brand: msg.brand });
          if (msg.state.serviceId && msg.state.serviceId !== prevService && !get().serviceId) void get().openService(msg.state.serviceId);
        } else if (msg.type === 'timers') {
          set({ timers: msg.timers, timersAt: Date.now() });
        } else if (msg.type === 'changed') {
          void get().refresh(msg.what);
        } else if (msg.type === 'nack' && (msg.code === 'not_activated' || msg.code === 'access_blocked')) {
          get().notify(translate(get().locale, msg.code === 'access_blocked' ? 'block.toast' : 'act.blocked', undefined, get().brand?.kind));
          if (get().activation?.status === 'none') set({ activationOpen: true });
        } else if (msg.type === 'nack' && msg.code !== 'start_of_service' && msg.code !== 'end_of_service') {
          get().notify(`${msg.code}`);
        }
      },
    });
    await Promise.all([get().refresh('services'), get().refresh('library'), get().refresh('songs'), get().refresh('media'), get().refresh('devices'), get().refresh('safe'), get().refresh('activation')]);
  },

  async refresh(what) {
    if (what === 'outline') { set({ outlineTick: get().outlineTick + 1 }); return; }
    const all = !what;
    const jobs: Promise<unknown>[] = [];
    if (all || what === 'services') jobs.push(api.services().then((services) => set({ services })));
    if ((all || what === 'slides') && get().serviceId) jobs.push(api.slides(get().serviceId!).then((slides) => set({ slides })));
    if ((all || what === 'moments') && get().serviceId) jobs.push(api.moments(get().serviceId!).then((moments) => set({ moments })));
    if (all || what === 'library') jobs.push(api.library().then((library) => set({ library })));
    if (all || what === 'songs') jobs.push(api.songs().then((songs) => set({ songs })));
    if (all || what === 'media') jobs.push(api.media().then((media) => set({ media })));
    if (all || what === 'devices') jobs.push(api.devices().then((devices) => set({ devices })));
    if (all || what === 'safe') jobs.push(api.safe().then((s) => set({ safeManual: s.manual })));
    if (all || what === 'activation') jobs.push(activationApi.get().then((activation) => set({ activation })));
    await Promise.allSettled(jobs);
  },

  async guarded(fn) {
    try { await fn(); return true; }
    catch (e) {
      if (e instanceof ApiError && e.code === 'safe_mode') get().notify(translate(get().locale, 'safe.blocked'));
      else get().notify(String(e));
      return false;
    }
  },

  async openService(id) {
    const [slides, moments] = await Promise.all([api.slides(id), api.moments(id).catch(() => [] as Moment[])]);
    set({ serviceId: id, slides, moments });
    // Abrir um culto para EDITAR não mexe no que está no ar; só carrega se não houver outro culto no ar.
    const live = get().live;
    if (!live?.serviceId || (live.serviceId !== id && !live.live)) get().send({ type: 'service.load', serviceId: id });
  },

  async setLocale(locale) {
    localStorage.setItem('beamly.locale', locale);
    set({ locale });
    await api.setSetting('locale', locale).catch(() => {});
  },
  async setBindings(next) {
    const prev = get().bindings;
    const projChanged = next.combos.projection !== prev.combos.projection;
    if (projChanged && window.beamly && !(await window.beamly.setProjectionKey(next.combos.projection))) return 'taken';
    set({ bindings: next });
    try { await api.setSetting('shortcuts', next); return 'ok'; }
    catch (e) {
      set({ bindings: prev });
      if (projChanged) await window.beamly?.setProjectionKey(prev.combos.projection);
      return e instanceof ApiError && e.status === 423 ? 'safe' : 'error';
    }
  },
  async setMargin(margin) {
    set({ margin });
    await api.setSetting('display.safeMargin', margin).catch(() => {});
    await window.beamly?.outputs.setMargin(margin);
  },
}));

export function useT() {
  const locale = useStore((s) => s.locale);
  const audience = useStore((s) => s.brand?.kind);
  return t0(locale, audience);
}

/** Estado efetivo do Safe Mode: o mesmo cálculo puro que o servidor aplica. */
export function useSafe() {
  const manual = useStore((s) => s.safeManual);
  const onAir = useStore((s) => !!s.live?.live);
  return safeStatus(manual, onAir);
}
