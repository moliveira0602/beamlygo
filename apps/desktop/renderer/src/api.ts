import type { BibleTranslation, Song, SongInput, BibleVerseDto, Moment, MomentInput, MomentPatch, ReadyReport, SafeStatus, SearchResult, Service, Slide, SlideContentInput, TimerDto } from '@beamly/protocol';

export interface LibraryItem { id: string; kind: 'song' | 'verse' | 'topic' | 'notice'; title: string; contents: SlideContentInput[] }
export interface SongImportReport { created: number; duplicates: number; errors: number; report: Array<{ name: string; status: 'created' | 'duplicate' | 'error'; title?: string; songId?: string; duplicateOf?: string[]; error?: string }> }
export interface SongHistoryRow { serviceId: string | null; serviceName: string | null; usedAt: string }
export interface MediaRow { hash: string; mime: string; size: number; originalName: string; createdAt: string; credit?: string; creditUrl?: string }
export interface PexelsPhoto { id: number; alt: string; width: number; height: number; photographer: string; photographerUrl: string; pageUrl: string; duration?: number }
export type PexelsKind = 'photo' | 'video';
export interface PexelsSearch { photos: PexelsPhoto[]; page: number; hasMore: boolean; hidden: number }
export interface DeviceInfo { id: string; name: string; role: string; createdAt: string; lastSeenAt: string | null; revokedAt: string | null; online: boolean }

export interface StageScreen { id: string; name: string; online: boolean; layout: string | null }

export interface LanAddress { ip: string; iface: string }
export interface RemoteInfo { enabled: boolean; port: number; addresses: LanAddress[]; sessionHours?: number }
export interface RemotePair { code: string; expiresAt: string; sessionHours: number; urls: Array<LanAddress & { url: string }> }
export interface RemoteDiag { enabled: boolean; port: number; addresses: LanAddress[]; selfCheck: 'ok' | 'failed' | 'off'; lanClients: number; remotes: Array<{ id: string; name: string; online: boolean; lastSeenAt: string | null; expiresAt: string | null }> }

export interface BibleLookup { label: string; book: number; translations: Array<{ id: string; abbreviation: string; verses: BibleVerseDto[] }> }
/** Uma passagem proposta pelo Beamly Sense, já confirmada (ou não) na tradução escolhida. */
export interface SenseHit { label: string; book: number; heard: string; confidence: 'high' | 'medium' | 'low'; reasons: string[]; found: boolean; verses: number; preview: string }
export interface BibleShown { content: SlideContentInput; chunks: number; index: number; book: number; first: { c: number; v: number }; last: { c: number; v: number }; label: string }
/** Rascunho da importação da programação: `songTitle: null` = o louvor não está na biblioteca. */
export interface ProgramItem { kind: 'song' | 'verse' | 'topic' | 'notice'; text: string; songTitle?: string | null; found?: boolean }
export interface ProgramMoment { kind: MomentInput['kind']; title: string; responsible: string; plannedSeconds: number; notes: string; items: ProgramItem[] }
export interface ProgramDraft { title: string; moments: ProgramMoment[]; ignored: string[] }
export interface ProgramReport { songsFound: number; songsMissing: number; versesMissing: number; slides: number }
export interface SenseMatch { label: string; preview: string }
export type BibleHit = BibleVerseDto & { label: string };
export class ApiError extends Error { constructor(public status: number, public code: string) { super(code); } }

async function req<T>(method: string, path: string, body?: unknown, raw?: { data: Blob; name: string }): Promise<T> {
  const r = await fetch(path, {
    method, credentials: 'same-origin',
    headers: raw ? { 'content-type': 'application/octet-stream', 'x-filename': encodeURIComponent(raw.name) } : body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: raw ? raw.data : body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({ error: 'error' }));
    throw new ApiError(r.status, (j as { error?: string }).error ?? 'error');
  }
  return r.status === 204 ? (undefined as T) : ((await r.json()) as T);
}

export const api = {
  services: () => req<Service[]>('GET', '/api/services'),
  createService: (name: string) => req<Service>('POST', '/api/services', { name }),
  renameService: (id: string, name: string) => req<Service>('PATCH', `/api/services/${id}`, { name }),
  duplicateService: (id: string, name: string) => req<Service>('POST', `/api/services/${id}/duplicate`, { name }),
  deleteService: (id: string) => req<void>('DELETE', `/api/services/${id}`),
  slides: (serviceId: string) => req<Slide[]>('GET', `/api/services/${serviceId}/slides`),
  addSlides: (serviceId: string, contents: SlideContentInput[], notes?: string[]) => req<Slide[]>('POST', `/api/services/${serviceId}/slides`, { contents, notes }),
  updateSlide: (id: string, content: SlideContentInput) => req<Slide>('PATCH', `/api/slides/${id}`, { content }),
  setNote: (id: string, note: string) => req<void>('PUT', `/api/slides/${id}/note`, { note }),
  bibleTranslations: () => req<BibleTranslation[]>('GET', '/api/bible/translations'),
  bibleImport: (b: { token: string; name: string; abbreviation: string; language: string; license: BibleTranslation['license']; licenseNote: string; source: string; declared: true; replace: boolean }) => req<BibleTranslation>('POST', '/api/bible/import', b),
  bibleRemove: (id: string) => req<void>('DELETE', `/api/bible/translations/${encodeURIComponent(id)}`),
  bibleLookup: (ref: string, ids: string[], loc: string) => req<BibleLookup>('GET', `/api/bible/lookup?ref=${encodeURIComponent(ref)}&t=${ids.map(encodeURIComponent).join(',')}&loc=${loc}`),
  bibleSearch: (q: string, id: string, loc: string) => req<BibleHit[]>('GET', `/api/bible/search?q=${encodeURIComponent(q)}&t=${encodeURIComponent(id)}&limit=40&loc=${loc}`),
  bibleToSlides: (b: { serviceId: string; ref: string; translations: string[]; momentId?: string | null; locale?: string }) => req<{ slides: Slide[]; previewed: boolean; label: string }>('POST', '/api/bible/to-slides', b),
  /** Extra culto: mostra uma passagem por cima do culto (ou só a pré-visualiza com dryRun); `step` anda de versículo em versículo. */
  bibleShow: (b: { ref?: string; translations: string[]; chunk?: number; step?: { book: number; c: number; v: number; dir: 'next' | 'prev' }; locale?: string; dryRun?: boolean }) =>
    req<BibleShown>('POST', '/api/bible/show', b),
  /** Beamly Sense: analisa texto (nunca áudio) e propõe passagens; nada é projetado nem guardado. */
  senseDetect: (b: { text: string; translations: string[]; locale?: string }) => req<{ hits: SenseHit[]; matches: SenseMatch[] }>('POST', '/api/sense/detect', b),
  setStageNote: (id: string, note: string) => req<void>('PUT', `/api/slides/${id}/stage-note`, { note }),
  stageMessage: () => req<{ message: { id: string; text: string } | null }>('GET', '/api/stage/message'),
  sendStageMessage: (text: string | null) => req<{ message: { id: string; text: string } | null }>('PUT', '/api/stage/message', { text }),
  removeSlide: (id: string) => req<void>('DELETE', `/api/slides/${id}`),
  reorder: (serviceId: string, ids: string[]) => req<void>('PUT', `/api/services/${serviceId}/order`, { ids }),
  library: () => req<LibraryItem[]>('GET', '/api/library'),
  saveLibrary: (item: Omit<LibraryItem, 'id'>) => req<LibraryItem>('POST', '/api/library', item),
  deleteLibrary: (id: string) => req<void>('DELETE', `/api/library/${id}`),
  pexelsStatus: () => req<{ configured: boolean; fromEnv: boolean }>('GET', '/api/pexels/status'),
  pexelsSetKey: (key: string | null) => req<{ configured: boolean }>('PUT', '/api/pexels/key', { key }),
  pexelsSearch: (category: string, page: number, kind: PexelsKind = 'photo') => req<PexelsSearch>('GET', `/api/pexels/search?category=${encodeURIComponent(category)}&page=${page}&kind=${kind}`),
  pexelsUse: (id: number, kind: PexelsKind = 'photo') => req<{ hash: string; mime: string; size: number; credit: string }>('POST', '/api/pexels/use', { id, kind }),
  timers: () => req<TimerDto[]>('GET', '/api/timers'),
  createTimer: (b: { label: string; mode: 'down' | 'up'; durationSeconds: number }) => req<{ id: string }>('POST', '/api/timers', b),
  updateTimer: (id: string, b: { label?: string; durationSeconds?: number }) => req<{ ok: true }>('PATCH', `/api/timers/${id}`, b),
  deleteTimer: (id: string) => req<{ ok: true }>('DELETE', `/api/timers/${id}`),
  projectTimer: (id: string, on: boolean) => req<{ ok: true }>('POST', `/api/timers/${id}/project`, { on }),
  songs: () => req<Song[]>('GET', '/api/songs'),
  createSong: (s: SongInput) => req<{ song: Song; duplicates: string[] }>('POST', '/api/songs', s),
  songFromText: (title: string, text: string) => req<{ song: Song; duplicates: string[] }>('POST', '/api/songs/from-text', { title, text }),
  updateSong: (id: string, s: SongInput) => req<{ song: Song; duplicates: string[] }>('PUT', `/api/songs/${id}`, s),
  favoriteSong: (id: string, favorite: boolean) => req<{ ok: true }>('PUT', `/api/songs/${id}/favorite`, { favorite }),
  deleteSong: (id: string) => req<void>('DELETE', `/api/songs/${id}`),
  songHistory: (id: string) => req<SongHistoryRow[]>('GET', `/api/songs/${id}/history`),
  insertSong: (id: string, b: { serviceId: string; arrangementId?: string | null; maxLines?: number }) => req<{ slides: Slide[] }>('POST', `/api/songs/${id}/insert`, b),
  importSongs: (files: Array<{ name: string; content: string }>, keepDuplicates: boolean) => req<SongImportReport>('POST', '/api/songs/import', { files, keepDuplicates }),
  deleteSongs: (ids: string[]) => req<{ deleted: number }>('POST', '/api/songs/delete', { ids }),
  /** Lê um documento ou texto colado e devolve um rascunho; nada é gravado. */
  parseProgram: (source: File | string, translation: string | null, loc: string) => {
    const q = `?loc=${loc}${translation ? `&t=${encodeURIComponent(translation)}` : ''}`;
    return typeof source === 'string'
      ? req<ProgramDraft>('POST', `/api/program/parse${q}`, { text: source })
      : req<ProgramDraft>('POST', `/api/program/parse${q}`, undefined, { data: source, name: source.name });
  },
  createFromProgram: (b: { name: string; translation: string | null; locale: string; moments: ProgramMoment[] }) => req<{ service: Service; report: ProgramReport }>('POST', '/api/program/create', b),
  setBackground: (serviceId: string, mediaId: string | null, slideIds: string[]) => req<{ updated: number }>('PUT', `/api/services/${serviceId}/background`, { mediaId, slideIds }),
  media: () => req<MediaRow[]>('GET', '/api/media'),
  upload: (file: File) => req<{ hash: string; mime: string; size: number }>('POST', '/api/media', undefined, { data: file, name: file.name }),
  devices: () => req<DeviceInfo[]>('GET', '/api/devices'),
  pair: (role: string, name: string) => req<{ code: string; expiresAt: string }>('POST', '/api/devices/pair', { role, name }),
  stageScreens: () => req<StageScreen[]>('GET', '/api/stage/screens'),
  setStageScreen: (id: string, layout: string) => req<void>('POST', `/api/stage/screens/${id}/layout`, { layout }),
  revoke: (id: string) => req<void>('DELETE', `/api/devices/${id}`),
  moments: (serviceId: string) => req<Moment[]>('GET', `/api/services/${serviceId}/moments`),
  createMoment: (serviceId: string, m: MomentInput) => req<Moment>('POST', `/api/services/${serviceId}/moments`, m),
  patchMoment: (id: string, patch: MomentPatch) => req<Moment>('PATCH', `/api/moments/${id}`, patch),
  reorderMoments: (serviceId: string, ids: string[]) => req<void>('PUT', `/api/services/${serviceId}/moments/order`, { ids }),
  deleteMoment: (id: string) => req<void>('DELETE', `/api/moments/${id}`),
  assignSlides: (momentId: string | null, slideIds: string[]) => req<void>('PUT', '/api/slides/assign', { momentId, slideIds }),
  search: (q: string, limit = 20, bible?: string | null, loc?: string) => req<SearchResult[]>('GET', `/api/search?q=${encodeURIComponent(q)}&limit=${limit}${bible ? `&bible=${encodeURIComponent(bible)}` : ''}${loc ? `&loc=${loc}` : ''}`),
  safe: () => req<SafeStatus>('GET', '/api/safe'),
  setSafe: (manual: boolean) => req<SafeStatus>('PUT', '/api/safe', { manual }),
  ready: (serviceId: string, deep = false) => req<ReadyReport>('GET', `/api/services/${serviceId}/ready${deep ? '?deep=1' : ''}`),
  remoteInfo: () => req<RemoteInfo>('GET', '/api/remote/info'),
  remoteEnable: (enabled: boolean) => req<RemoteInfo>('POST', '/api/remote/enable', { enabled }),
  remotePair: (name: string, role: 'remote' | 'stage' = 'remote', layout?: string) => req<RemotePair>('POST', '/api/remote/pair', { name, role, ...(layout ? { layout } : {}) }),
  remoteDiag: () => req<RemoteDiag>('GET', '/api/remote/diagnostics'),
  outline: () => req<{ text: string; page: number; total: number }>('GET', '/api/outline'),
  setOutline: (text: string) => req<{ text: string; page: number; total: number }>('PUT', '/api/outline', { text }),
  outlineStep: (delta: 1 | -1) => req<void>('POST', '/api/outline/step', { delta }),
  getSetting: <T,>(key: string) => req<{ value: T | null }>('GET', `/api/settings/${key}`),
  setSetting: (key: string, value: unknown) => req<void>('PUT', `/api/settings/${key}`, { value }),
};

export const mediaUrl = (hash: string) => `/media/${hash}`;

export interface TelemetryStatus { configured: boolean; decided: boolean; enabled: boolean; shareIdentity: boolean; installationId: string | null; lastSentAt: string | null; lastError: string | null }
export interface ActivationForm { churchName: string; city: string; contactName: string; email: string; phone: string }
export interface ActivationStatus { required: boolean; status: 'none' | 'pending' | 'denied' | 'active'; request: ActivationForm | null; blocked: boolean }
export const activationApi = {
  get: () => req<ActivationStatus>('GET', '/api/activation'),
  request: (form: ActivationForm) => req<ActivationStatus>('POST', '/api/activation', form),
  check: () => req<ActivationStatus>('POST', '/api/activation/check'),
};
export const telemetryApi = {
  get: () => req<TelemetryStatus>('GET', '/api/telemetry'),
  set: (enabled: boolean, shareIdentity: boolean) => req<TelemetryStatus>('PUT', '/api/telemetry', { enabled, shareIdentity }),
  forget: () => req<TelemetryStatus>('DELETE', '/api/telemetry'),
};
