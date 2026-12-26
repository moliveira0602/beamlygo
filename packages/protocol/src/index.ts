import { z } from 'zod';

export const PROTOCOL_VERSION = 1 as const;

// ───────────── Papéis e permissões ─────────────
export const Role = z.enum(['operator', 'remote', 'stage', 'display', 'viewer']);
export type Role = z.infer<typeof Role>;

// ───────────── Domínio partilhado ─────────────
export const SlideKind = z.enum(['song', 'verse', 'topic', 'notice']);
export type SlideKind = z.infer<typeof SlideKind>;

/** Conteúdo imutável de uma revisão de slide (é isto que o Display renderiza). */
export const SlideContent = z.object({
  kind: SlideKind,
  title: z.string().max(200),
  text: z.string().max(5000),
  reference: z.string().max(200).nullable().default(null),
  groupLabel: z.string().max(200).nullable().default(null),
  /** hash SHA-256 (hex) de um ficheiro no media store local; nunca um URL externo */
  backgroundMediaId: z.string().regex(/^[a-f0-9]{64}$/).nullable().default(null),
  /** só para escolher <img> ou <video> no Display; vem do tipo real do ficheiro */
  backgroundKind: z.enum(['image', 'video']).nullable().default(null),
  /** tema visual (ver @beamly/rendering THEMES); null = tema clássico. Ids desconhecidos caem no clássico. */
  themeId: z.string().regex(/^[a-z0-9-]{1,40}$/).nullable().default(null),
});
export type SlideContent = z.infer<typeof SlideContent>;
export type SlideContentInput = z.input<typeof SlideContent>;

export const Slide = z.object({
  id: z.string(),
  serviceId: z.string(),
  position: z.number().int(),
  rev: z.number().int().min(1),
  note: z.string().max(5000), // privado: nunca vai para o Display
  /** momento do culto a que pertence (Beamly Flow); null = sem momento */
  momentId: z.string().nullable().default(null),
  /** nota AUTORIZADA para o monitor de palco (escrita à parte da nota privada; só o papel `stage` e o operador a veem) */
  stageNote: z.string().max(2000).default(''),
  content: SlideContent,
});
export type Slide = z.infer<typeof Slide>;

/** Versão pública de um slide: sem notas. É a única forma enviada ao Display. */
export const PublicSlide = z.object({ id: z.string(), rev: z.number().int(), content: SlideContent });
export type PublicSlide = z.infer<typeof PublicSlide>;

export const Service = z.object({
  id: z.string(),
  name: z.string().max(200),
  createdAt: z.string(),
  updatedAt: z.string(),
  slideCount: z.number().int().optional(),
});
export type Service = z.infer<typeof Service>;

// ───────────── Estado ao vivo ─────────────
export const SlideRef = z.object({ slideId: z.string(), rev: z.number().int() });
export type SlideRef = z.infer<typeof SlideRef>;

export const LiveState = z.object({
  seq: z.number().int(),
  serviceId: z.string().nullable(),
  preview: SlideRef.nullable(),
  live: SlideRef.nullable(),
  blank: z.boolean(),
  /** modo direto: selecionar um slide coloca-o logo no ar */
  direct: z.boolean(),
  /** após falha: conteúdo que SERIA retomado; o Display fica em preto até confirmação */
  recovery: SlideRef.nullable(),
  /**
   * "Extra culto": conteúdo avulso (p.ex. um versículo lido de improviso) projetado POR CIMA do culto, sem entrar no programa.
   * `live` mantém o slide do programa: ao limpar o extra, o Display volta exatamente onde estava.
   */
  overlay: z.object({ id: z.string(), content: SlideContent }).nullable().default(null),
});
export type LiveState = z.infer<typeof LiveState>;

export const initialLiveState = (): LiveState => ({
  seq: 0,
  serviceId: null,
  preview: null,
  live: null,
  blank: false,
  direct: false,
  recovery: null,
  overlay: null,
});

// ───────────── Comandos (cliente → servidor) ─────────────
export const Command = z.discriminatedUnion('type', [
  z.object({ type: z.literal('service.load'), serviceId: z.string() }),
  z.object({ type: z.literal('preview.select'), slideId: z.string() }),
  z.object({ type: z.literal('live.take') }),
  z.object({ type: z.literal('live.goto'), slideId: z.string() }),
  z.object({ type: z.literal('live.next') }),
  z.object({ type: z.literal('live.prev') }),
  z.object({ type: z.literal('live.blank'), on: z.boolean().optional() }),
  z.object({ type: z.literal('live.direct'), on: z.boolean() }),
  z.object({ type: z.literal('live.resume') }),
  z.object({ type: z.literal('live.discard') }),
  z.object({ type: z.literal('live.stop') }),
  z.object({ type: z.literal('overlay.show'), content: SlideContent }),
  z.object({ type: z.literal('overlay.clear') }),
  z.object({ type: z.literal('timer.start'), id: z.string().max(64) }),
  z.object({ type: z.literal('timer.pause'), id: z.string().max(64) }),
  z.object({ type: z.literal('timer.reset'), id: z.string().max(64) }),
]);
export type Command = z.infer<typeof Command>;

/** Comandos que cada papel pode enviar. Verificado no servidor, nunca só na UI. */
export const ROLE_COMMANDS: Record<Role, ReadonlyArray<Command['type']>> = {
  operator: [
    'service.load', 'preview.select', 'live.take', 'live.goto', 'live.next', 'live.prev',
    'live.blank', 'live.direct', 'live.resume', 'live.discard', 'live.stop', 'overlay.show', 'overlay.clear',
    'timer.start', 'timer.pause', 'timer.reset',
  ],
  remote: ['preview.select', 'live.take', 'live.goto', 'live.next', 'live.prev', 'live.blank', 'overlay.clear', 'timer.start', 'timer.pause', 'timer.reset'],
  stage: [],
  display: [],
  viewer: [],
};

// ───────────── Mensagens WebSocket ─────────────
export const ClientMessage = z.object({
  v: z.literal(PROTOCOL_VERSION),
  /** id único do comando, para idempotência (reenvio/duplo toque do Remote) */
  id: z.string().min(8).max(64),
  command: Command,
});
export type ClientMessage = z.infer<typeof ClientMessage>;

/** O que da igreja é público (vai para o projetor): nunca contactos nem nomes de pessoas. */
export interface Brand { name: string; logo: string | null; logoOnSlides: boolean; kind: 'church' | 'event'; bible: boolean }

/** Perfil da igreja ou organização, guardado só neste computador. */
export const Profile = z.object({
  kind: z.enum(['church', 'event']).default('church'),
  /** só conta no modo evento: a igreja vê sempre a Bíblia */
  showBible: z.boolean().default(false),
  name: z.string().trim().max(120).default(''),
  city: z.string().trim().max(120).default(''),
  responsible: z.string().trim().max(120).default(''),
  email: z.string().trim().max(160).default(''),
  phone: z.string().trim().max(40).default(''),
  logo: z.string().regex(/^[a-f0-9]{64}$/).nullable().default(null),
  logoOnSlides: z.boolean().default(false),
});
export type Profile = z.infer<typeof Profile>;

export type ServerMessage =
  | { v: 1; type: 'hello'; role: Role; serverVersion: string }
  | { v: 1; type: 'state'; state: LiveState; liveSlide: PublicSlide | null; previewSlide: Slide | null; recoverySlide: Slide | null; brand: Brand | null }
  | { v: 1; type: 'ack'; id: string; ok: true; duplicate?: boolean }
  | { v: 1; type: 'nack'; id: string; code: string; message: string }
  | { v: 1; type: 'stage'; view: StageView }
  /** a Central mandou este ecrã de palco mostrar outro layout */
  | { v: 1; type: 'layout'; layout: string }
  | { v: 1; type: 'timers'; timers: TimerDto[] }
  | { v: 1; type: 'changed'; what: 'services' | 'slides' | 'library' | 'media' | 'devices' | 'safe' | 'moments' | 'bible' | 'songs' | 'outline' | 'activation'; serviceId?: string };

// ───────────── Cronómetros livres ─────────────
export const TimerDto = z.object({
  id: z.string(), label: z.string(), mode: z.enum(['down', 'up']), durationSeconds: z.number().int(),
  running: z.boolean(),
  /** tempo decorrido no instante em que o servidor enviou (o cliente soma o que passou desde a receção) */
  elapsedMs: z.number().int(),
  projected: z.boolean(),
});
export type TimerDto = z.infer<typeof TimerDto>;

// ───────────── Bíblia (traduções instaladas pelo utilizador) ─────────────
export const BibleLicenseId = z.enum(['public-domain', 'open', 'user-licensed']);
export const BibleTranslation = z.object({
  id: z.string(), name: z.string(), abbreviation: z.string(), language: z.string(),
  license: BibleLicenseId, licenseNote: z.string(), source: z.string(), verseCount: z.number().int(), installedAt: z.string(),
});
export type BibleTranslation = z.infer<typeof BibleTranslation>;
export interface BibleVerseDto { book: number; chapter: number; verse: number; text: string }

// ───────────── Beamly Stage (monitor de palco) ─────────────
export const StageSlide = z.object({
  title: z.string(), text: z.string(), reference: z.string().nullable(), groupLabel: z.string().nullable(),
  /** letra com acordes (ChordPro) e tom, quando o louvor os tem; só vai para os ecrãs de palco */
  chords: z.string().nullable().optional(), key: z.string().optional(),
});
export type StageSlide = z.infer<typeof StageSlide>;
export const StageView = z.object({
  /** esboço da pregação: a página em que o pastor vai (avança à parte do que o público vê) */
  outline: z.object({ page: z.number().int(), total: z.number().int(), text: z.string(), next: z.string() }).nullable().optional(),
  /** o que está no ar (as letras continuam visíveis para os músicos mesmo com o ecrã preto) */
  current: StageSlide.nullable(),
  next: StageSlide.nullable(),
  blank: z.boolean(),
  moment: z.object({
    title: z.string(), kind: z.string(), responsible: z.string(), plannedSeconds: z.number().int(),
    /** quando o momento entrou no ar nesta sessão do servidor (null se desconhecido, p.ex. após reinício) */
    startedAt: z.string().nullable(),
  }).nullable(),
  nextMoment: z.object({ title: z.string(), kind: z.string() }).nullable(),
  /** nota autorizada do slide no ar */
  note: z.string(),
  /** mensagem silenciosa do operador (nunca vai para o Display) */
  message: z.object({ id: z.string(), text: z.string() }).nullable(),
  /** para o cliente corrigir a diferença de relógio */
  serverTime: z.string(),
});
export type StageView = z.infer<typeof StageView>;

// ───────────── Beamly Flow (momentos do culto) ─────────────
export const MomentKind = z.enum(['welcome', 'prayer', 'worship', 'announcements', 'offering', 'sermon', 'custom', 'closing']);
export type MomentKind = z.infer<typeof MomentKind>;
export const MOMENT_KINDS = MomentKind.options;
/** Estados guardados. "Em curso" NÃO se guarda: deriva de haver um slide do momento no ar. */
export const MomentState = z.enum(['pending', 'prepared', 'done', 'skipped']);
export type MomentState = z.infer<typeof MomentState>;
export const Moment = z.object({
  id: z.string(),
  serviceId: z.string(),
  position: z.number().int(),
  kind: MomentKind,
  title: z.string().min(1).max(120),
  responsible: z.string().max(120),
  /** privado: só o operador local; nunca vai para Display, Remote nem Stage */
  notes: z.string().max(5000),
  plannedSeconds: z.number().int().min(0).max(24 * 3600),
  state: MomentState,
});
export type Moment = z.infer<typeof Moment>;
// Campos sem defaults: um patch NUNCA pode repor campos que não vieram (Zod aplica defaults dentro de .partial()).
const momentFields = {
  kind: MomentKind,
  title: z.string().trim().min(1).max(120),
  responsible: z.string().max(120),
  notes: z.string().max(5000),
  plannedSeconds: z.number().int().min(0).max(24 * 3600),
};
export const MomentInput = z.object({
  kind: momentFields.kind,
  title: momentFields.title,
  responsible: momentFields.responsible.default(''),
  notes: momentFields.notes.default(''),
  plannedSeconds: momentFields.plannedSeconds.default(0),
});
export type MomentInput = z.input<typeof MomentInput>;
export const MomentPatch = z.object(momentFields).partial().extend({ state: MomentState.optional() });
export type MomentPatch = z.infer<typeof MomentPatch>;

// ───────────── Biblioteca musical ─────────────
export const SongSectionKind = z.enum(['verse', 'chorus', 'prechorus', 'bridge', 'intro', 'outro', 'tag', 'other']);
export type SongSectionKind = z.infer<typeof SongSectionKind>;
export const SongSection = z.object({
  /** identificador estável dentro da música (os arranjos referem-no) */
  id: z.string().regex(/^[a-z0-9]{1,12}$/),
  kind: SongSectionKind,
  label: z.string().max(60),
  text: z.string().max(5000),
});
export type SongSection = z.infer<typeof SongSection>;
export const SongArrangement = z.object({
  id: z.string().regex(/^[a-z0-9]{1,12}$/),
  name: z.string().min(1).max(60),
  /** ordem de execução: ids de secções (podem repetir-se, p.ex. o refrão) */
  order: z.array(z.string()).min(1).max(120),
});
export type SongArrangement = z.infer<typeof SongArrangement>;
export const SongInput = z.object({
  title: z.string().trim().min(1).max(200),
  authors: z.string().max(300).default(''),
  copyright: z.string().max(500).default(''),
  /** número de licença de música (CCLI ou outro), só para registo */
  ccli: z.string().max(40).default(''),
  key: z.string().max(12).default(''),
  themes: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  notes: z.string().max(2000).default(''),
  source: z.string().max(120).default(''),
  sections: z.array(SongSection).min(1).max(60),
  arrangements: z.array(SongArrangement).max(12).default([]),
}).superRefine((s, ctx) => {
  const ids = new Set<string>();
  for (const x of s.sections) { if (ids.has(x.id)) ctx.addIssue({ code: 'custom', message: 'duplicate_section_id', path: ['sections'] }); ids.add(x.id); }
  for (const a of s.arrangements) for (const id of a.order) if (!ids.has(id)) ctx.addIssue({ code: 'custom', message: 'unknown_section_in_arrangement', path: ['arrangements'] });
});
export type SongInput = z.input<typeof SongInput>;
export type SongData = z.infer<typeof SongInput>;
export interface Song extends SongData {
  id: string;
  favorite: boolean;
  useCount: number;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

// ───────────── Quick Find ─────────────
export const SearchResult = z.object({
  id: z.string(),
  kind: z.enum(['service', 'slide', 'song', 'verse', 'topic', 'notice', 'media', 'bible']),
  title: z.string(),
  snippet: z.string().nullable(),
  /** nome do culto (para slides) */
  context: z.string().nullable(),
  score: z.number(),
  serviceId: z.string().optional(),
  slideId: z.string().optional(),
  libraryId: z.string().optional(),
  songId: z.string().optional(),
  hash: z.string().optional(),
  /** resultado da Bíblia: referência já formatada e tradução em que foi encontrada */
  bibleRef: z.string().optional(),
  translationId: z.string().optional(),
});
export type SearchResult = z.infer<typeof SearchResult>;

// ───────────── Safe Mode ─────────────
export const SafeReason = z.enum(['manual', 'on_air']);
export const SafeStatus = z.object({ manual: z.boolean(), onAir: z.boolean(), active: z.boolean(), reason: SafeReason.nullable() });
export type SafeStatus = z.infer<typeof SafeStatus>;

// ───────────── Ready Check ─────────────
export const ReadySeverity = z.enum(['ok', 'info', 'attention', 'critical']);
export type ReadySeverity = z.infer<typeof ReadySeverity>;
export const ReadyItem = z.object({
  /** código estável; a UI traduz `ready.<code>` */
  code: z.string(),
  severity: ReadySeverity,
  params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  /** slides afetados (para saltar/corrigir) */
  slideIds: z.array(z.string()).optional(),
});
export type ReadyItem = z.infer<typeof ReadyItem>;
export const ReadyReport = z.object({
  status: z.enum(['ready', 'attention', 'critical']),
  items: z.array(ReadyItem),
  checkedAt: z.string(),
  deep: z.boolean(),
});
export type ReadyReport = z.infer<typeof ReadyReport>;

export const MAX_WS_MESSAGE_BYTES = 8 * 1024;
