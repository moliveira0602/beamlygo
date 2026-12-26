import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import { existsSync } from 'node:fs';
import { statfs } from 'node:fs/promises';
import http from 'node:http';
import type { Socket } from 'node:net';
import { join } from 'node:path';
import { z } from 'zod';
import { BeamlyDb, type DeviceRow } from '@beamly/database';
import { MAX_WS_MESSAGE_BYTES, MomentInput, MomentPatch, Profile, Role, SlideContent, type SearchResult } from '@beamly/protocol';
import { evaluateReadiness, formatReference, momentToCompleteOnLeave, parseReference, SAFE_EDITABLE_SETTINGS, safeStatus, searchDocs, stripChords, LOCAL_STAGE_NAME, STAGE_LAYOUT_IDS, type MediaState, type SearchDoc } from '@beamly/core';
import { registerBibleRoutes, resolveBible, bibleLocale } from './bible-routes';
import { registerSenseRoutes } from './sense-routes';
import { registerProgramRoutes } from './program-routes';
import { registerSongRoutes } from './song-routes';
import { registerPexelsRoutes } from './pexels-routes';
import { registerTimerRoutes } from './timer-routes';
import { LiveService } from './live-service';
import { MediaStore, sniffMime } from './media';
import { SECURITY_HEADERS, buildCsp, isAllowedHost, isLanAllowedRoute, isLoopbackAddress, isSameOrigin, lanAddresses, localAddresses } from './security';
import { ActivationRequest, createActivation } from './activation.ts';
import { createCloud, type TelemetryConfig } from './cloud.ts';
import { createTelemetry } from './telemetry.ts';

const MAX_WS_PER_DEVICE = 6;
const MAX_WRONG_CODES = 12;

export interface LocalServerOptions {
  dataDir: string;
  version: string;
  /** 127.0.0.1 por omissão. Só abrir à LAN (0.0.0.0) quando o Remote estiver ativo. */
  host?: string;
  /** Porta preferida; se ocupada, o SO escolhe uma livre. */
  port?: number;
  /** Pastas com as apps estáticas já compiladas. */
  webRoots?: Partial<Record<'studio' | 'display' | 'remote' | 'stage', string>>;
  /** Porta preferida do listener de rede (Remote). 0 = livre. */
  lanPort?: number;
  db?: BeamlyDb;
  /** Só para testes: `fetch` usado para falar com a Pexels. */
  pexelsFetch?: typeof fetch;
  /** Projeto Supabase que recebe o estado da instalação (só com autorização). Vazio = desligado. */
  telemetry?: TelemetryConfig;
  /** Só para testes: `fetch` usado pelo envio do estado. */
  telemetryFetch?: typeof fetch;
  /** chave Pexels por defeito (lida de um ficheiro fora do Git, embutido na build) */
  pexelsDefaultKey?: string;
}

export interface LocalServer {
  url: string;
  port: number;
  host: string;
  db: BeamlyDb;
  live: LiveService;
  media: MediaStore;
  /** Emite um token novo para um dispositivo (usado só pelo processo principal da app). */
  issueDevice(role: Role, name: string, ttlHours?: number): { device: DeviceRow; token: string };
  lan: { enable(): Promise<number>; disable(): Promise<void>; readonly enabled: boolean; readonly port: number };
  close(): Promise<void>;
}

const COOKIE = 'beamly_token';
const idParam = z.object({ id: z.string().min(1).max(64) });
const nameBody = z.object({ name: z.string().min(1).max(200) });
const SETTING_KEYS = new Set(['locale', 'display.outputs', 'display.safeMargin', 'app.windowBounds', 'remote.enabled', 'remote.sessionHours', 'shortcuts', 'profile', 'app.tour']);
const DEFAULT_REMOTE_HOURS = 12;

declare module 'fastify' {
  interface FastifyRequest { device?: DeviceRow }
}

export async function startLocalServer(opts: LocalServerOptions): Promise<LocalServer> {
  const db = opts.db ?? BeamlyDb.open(join(opts.dataDir, 'beamly.db'), { backupDir: join(opts.dataDir, 'backups') });
  const media = new MediaStore(join(opts.dataDir, 'media'));
  const live = new LiveService(db, opts.version);
  // Endereços locais podem mudar (Wi-Fi novo): recalcular com cache curto.
  let allowedHosts = localAddresses();
  let allowedAt = Date.now();
  const hosts = () => { if (Date.now() - allowedAt > 10_000) { allowedHosts = localAddresses(); allowedAt = Date.now(); } return allowedHosts; };
  const host = opts.host ?? '127.0.0.1';
  const isLan = (req: FastifyRequest) => !isLoopbackAddress(req.raw.socket.localAddress);

  // forceCloseConnections: ao encerrar, fecha também as ligações keep-alive (senão o close() espera por clientes parados).
  const app = Fastify({ logger: false, bodyLimit: 1024 * 1024, trustProxy: false, forceCloseConnections: true });
  await app.register(fastifyCookie);
  await app.register(fastifyRateLimit, { global: false });
  await app.register(fastifyWebsocket, { options: { maxPayload: MAX_WS_MESSAGE_BYTES, clientTracking: false } });
  // sem limite próprio: cada rota que aceita ficheiros grandes declara o seu (as outras ficam com 1 MB)
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));

  // ───────── Guardas globais ─────────
  app.addHook('onRequest', async (req, reply) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) reply.header(k, v);
    if (!isAllowedHost(req.headers.host, hosts())) return reply.code(421).send({ error: 'bad_host' });
    if (!isSameOrigin(req.headers.origin, req.headers.host)) return reply.code(403).send({ error: 'bad_origin' });
    // Pedidos vindos da rede: só a superfície do Remote/Display (allowlist), nunca a gestão.
    if (isLan(req) && !isLanAllowedRoute(req.method, req.url.split('?')[0]!)) return reply.code(403).send({ error: 'lan_forbidden' });
  });
  // Bloqueada no painel: o servidor local não aceita alterações de ninguém (só perguntar se já foi desbloqueada).
  app.addHook('onRequest', async (req, reply) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS' || req.url.startsWith('/api/activation')) return;
    if (activation.blocked()) return reply.code(403).send({ error: 'access_blocked' });
  });
  app.addHook('onSend', async (_req, reply, payload) => {
    const type = String(reply.getHeader('content-type') ?? '');
    if (type.startsWith('text/html')) reply.header('Content-Security-Policy', buildCsp(_req.headers.host));
    if (!reply.hasHeader('cache-control') && !_req.url.startsWith('/api/')) reply.header('Cache-Control', 'no-cache');
    return payload;
  });

  const tokenOf = (req: FastifyRequest): string | null => {
    const auth = req.headers.authorization;
    if (auth?.startsWith('Bearer ')) return auth.slice(7);
    return req.cookies[COOKIE] ?? null;
  };
  const authenticate = (req: FastifyRequest): DeviceRow | null => {
    const t = tokenOf(req);
    const d = t ? db.authenticate(t) : null;
    // O operador (Studio) é local: um token de operador roubado não serve a partir da rede.
    if (d && d.role === 'operator' && isLan(req)) return null;
    return d;
  };
  /** Fábrica de guardas por papel: 401 sem token válido, 403 com papel insuficiente. */
  const need = (...roles: Role[]) => async (req: FastifyRequest, reply: FastifyReply) => {
    const device = authenticate(req);
    if (!device) return reply.code(401).send({ error: 'unauthorized' });
    if (!roles.includes(device.role)) return reply.code(403).send({ error: 'forbidden' });
    req.device = device;
  };
  const operatorOnly = { onRequest: need('operator') };
  const loopbackOnly = async (req: FastifyRequest, reply: FastifyReply) => { if (isLan(req)) return reply.code(403).send({ error: 'local_only' }); };
  const localOperator = { onRequest: [loopbackOnly, need('operator')] };
  const readers = { onRequest: need('operator', 'remote') };

  // ───────── Safe Mode ─────────
  // Decidido aqui, no servidor: a interface só reflete. Um cliente alterado não o contorna.
  const safeNow = () => safeStatus(db.getSetting<boolean>('safe.manual', false) === true, !!live.current.live);
  const unlessSafe = async (_req: FastifyRequest, reply: FastifyReply) => {
    const s = safeNow();
    if (s.active) return reply.code(423).send({ error: 'safe_mode', reason: s.reason });
  };
  /** Rotas destrutivas do operador: autenticação e depois Safe Mode. */
  const destructive = { onRequest: [need('operator'), unlessSafe] };

  // ───────── Estado da instalação (opcional, com autorização) ─────────
  const cloud = createCloud(opts.telemetry, opts.telemetryFetch);
  const telemetry = createTelemetry({ db, media, live, dataDir: opts.dataDir, version: opts.version, cloud });
  const activation = createActivation({
    db, cloud, version: opts.version, identity: telemetry.identity,
    shares: () => telemetry.status().enabled,
    onActive() {
      // o formulário explica-o: com a ativação, o estado da instalação passa a ser enviado (pode desligar-se nas Configurações)
      if (!telemetry.status().decided) void telemetry.set(true, true).catch(() => {});
    },
    onBlocked: () => live.shutOff(),
    onChange() { live.broadcastState(); live.broadcastChanged('activation'); },
  });
  live.locked = () => activation.locked() ? 'not_activated' : activation.blocked() ? 'access_blocked' : false;
  if (activation.blocked()) live.shutOff(); // abre sem nada por retomar
  app.get('/api/activation', localOperator, async () => activation.status());
  app.post('/api/activation', localOperator, async (req, reply) => {
    const b = ActivationRequest.safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'bad_request' });
    try { return await activation.request(b.data); }
    catch (e) { return reply.code(502).send({ error: (e as Error).message === 'try_later' ? 'try_later' : 'unreachable' }); }
  });
  app.post('/api/activation/check', localOperator, async (_req, reply) => {
    try { return await activation.check(); }
    catch { return reply.code(502).send({ error: 'unreachable' }); }
  });
  app.get('/api/telemetry', localOperator, async () => telemetry.status());
  app.put('/api/telemetry', localOperator, async (req, reply) => {
    const b = z.object({ enabled: z.boolean(), shareIdentity: z.boolean() }).safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'bad_request' });
    return telemetry.set(b.data.enabled, b.data.shareIdentity);
  });
  app.delete('/api/telemetry', localOperator, async (_req, reply) => {
    try {
      const s = await telemetry.forget();
      await activation.check().catch(() => {}); // um pedido pendente também foi apagado
      return s;
    } catch { return reply.code(502).send({ error: 'unreachable' }); }
  });

  // ───────── Público (sem dados sensíveis) ─────────
  let wrongCodes = 0;
  app.get('/healthz', async () => ({ ok: true, version: opts.version }));

  app.post('/api/pair/redeem', { config: { rateLimit: { max: 8, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = z.object({ code: z.string().regex(/^\d{7}$/) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'bad_code' });
    const res = db.redeemPairing(body.data.code);
    if (!res) {
      // muitos códigos errados (de vários endereços): os códigos por usar deixam de valer
      if (++wrongCodes >= MAX_WRONG_CODES) { db.expirePairings(); wrongCodes = 0; }
      return reply.code(400).send({ error: 'invalid_or_expired_code' });
    }
    wrongCodes = 0;
    reply.setCookie(COOKIE, res.token, { httpOnly: true, sameSite: 'strict', path: '/', maxAge: 60 * 60 * 24 * 365 });
    live.broadcastChanged('devices');
    return { role: res.device.role, name: res.device.name };
  });

  /** O próprio dispositivo desemparelha-se: revoga o token e limpa o cookie. */
  app.post('/api/logout', { onRequest: need('remote', 'stage', 'display', 'viewer') }, async (req, reply) => {
    db.revokeDevice(req.device!.id);
    live.dropDevice(req.device!.id);
    live.broadcastChanged('devices');
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/me', { onRequest: need('operator', 'remote', 'stage', 'display', 'viewer') }, async (req) => ({
    id: req.device!.id, role: req.device!.role, name: req.device!.name,
  }));

  // ───────── WebSocket ─────────
  app.get('/ws', {
    websocket: true,
    onRequest: need('operator', 'remote', 'stage', 'display', 'viewer'),
  }, (socket, req) => {
    const device = req.device!;
    const viaLan = isLan(req);
    if (viaLan) live.trimDevice(device.id, MAX_WS_PER_DEVICE - 1);
    // contas separadas: a rede nunca ocupa os lugares do operador e dos ecrãs deste computador
    if ((viaLan ? live.lanClientCount : live.clientCount - live.lanClientCount) >= 32) return socket.close(4429, 'too_many');
    const { layout } = req.query as { layout?: unknown };
    live.addClient(socket as never, device.role, device.id, viaLan, STAGE_LAYOUT_IDS.find((id) => id === layout), device.expiresAt);
    let alive = true;
    socket.on('pong', () => { alive = true; });
    const timer = setInterval(() => {
      live.dropExpired();
      if (!alive) return socket.terminate();
      alive = false;
      socket.ping();
    }, 15_000);
    socket.on('close', () => clearInterval(timer));
  });

  app.get('/api/live', operatorOnly, async () => live.current);

  // ───────── Cultos e slides ─────────
  app.get('/api/services', readers, async () => db.listServices());
  app.post('/api/services', operatorOnly, async (req, reply) => {
    const b = nameBody.parse(req.body);
    const s = db.createService(b.name);
    live.broadcastChanged('services');
    return reply.code(201).send(s);
  });
  app.patch('/api/services/:id', operatorOnly, async (req) => {
    const { id } = idParam.parse(req.params);
    db.renameService(id, nameBody.parse(req.body).name);
    live.broadcastChanged('services');
    return db.getService(id);
  });
  app.delete('/api/services/:id', destructive, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    // Ação destrutiva bloqueada enquanto o culto está no ar.
    if (live.current.serviceId === id && live.current.live) return reply.code(409).send({ error: 'service_is_live' });
    db.deleteService(id);
    live.broadcastChanged('services');
    return reply.code(204).send();
  });
  app.post('/api/services/:id/duplicate', operatorOnly, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const copy = db.duplicateService(id, nameBody.parse(req.body).name);
    live.broadcastChanged('services');
    return reply.code(201).send(copy);
  });
  app.get('/api/services/:id/slides', readers, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!db.getService(id)) return reply.code(404).send({ error: 'not_found' });
    const slides = db.listSlides(id);
    // O Remote nunca recebe notas privadas.
    return req.device!.role === 'operator' ? slides : slides.map((s) => ({ ...s, note: '', stageNote: '' }));
  });
  app.post('/api/services/:id/slides', operatorOnly, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!db.getService(id)) return reply.code(404).send({ error: 'not_found' });
    const b = z.object({ contents: z.array(SlideContent).min(1).max(200), notes: z.array(z.string().max(5000)).optional() }).parse(req.body);
    const created = db.addSlides(id, b.contents, b.notes);
    live.broadcastChanged('slides', id);
    return reply.code(201).send(created);
  });
  app.put('/api/services/:id/order', operatorOnly, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const b = z.object({ ids: z.array(z.string()).max(1000) }).parse(req.body);
    try { db.reorderSlides(id, b.ids); } catch { return reply.code(409).send({ error: 'reorder_mismatch' }); }
    live.broadcastChanged('slides', id);
    return { ok: true };
  });
  /** Põe (ou tira) o fundo em vários slides de uma vez: tudo ou nada. É uma edição, permitida em Safe Mode. */
  app.put('/api/services/:id/background', operatorOnly, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const b = z.object({ mediaId: z.string().regex(/^[a-f0-9]{64}$/).nullable(), slideIds: z.array(z.string()).min(1).max(1000) }).parse(req.body);
    const item = b.mediaId ? db.getMedia(b.mediaId) : null;
    if (b.mediaId && !item) return reply.code(404).send({ error: 'unknown_media' });
    const own = db.listSlides(id).filter((s) => b.slideIds.includes(s.id));
    if (own.length !== new Set(b.slideIds).size) return reply.code(400).send({ error: 'unknown_slide' });
    const kind = item ? (item.mime.startsWith('video') ? 'video' as const : 'image' as const) : null;
    const updated = db.tx(() => own.map((s) => db.updateSlide(s.id, { ...s.content, backgroundMediaId: b.mediaId, backgroundKind: kind })));
    for (const s of updated) live.refreshPreview(s.id, s.rev);
    live.broadcastChanged('slides', id);
    live.broadcastState();
    return { updated: updated.length };
  });
  app.patch('/api/slides/:id', operatorOnly, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!db.getSlide(id)) return reply.code(404).send({ error: 'not_found' });
    const b = z.object({ content: SlideContent }).parse(req.body);
    const updated = db.updateSlide(id, b.content);
    live.refreshPreview(updated.id, updated.rev);
    live.broadcastChanged('slides', updated.serviceId);
    live.broadcastState();
    return updated;
  });
  app.put('/api/slides/:id/note', operatorOnly, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!db.getSlide(id)) return reply.code(404).send({ error: 'not_found' });
    db.setNote(id, z.object({ note: z.string().max(5000) }).parse(req.body).note);
    return { ok: true };
  });
  /** Nota autorizada para o palco: separada da nota privada (que nunca sai do operador). */
  app.put('/api/slides/:id/stage-note', operatorOnly, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!db.getSlide(id)) return reply.code(404).send({ error: 'not_found' });
    db.setStageNote(id, z.object({ note: z.string().max(2000) }).parse(req.body).note);
    live.broadcastChanged('slides', db.getSlide(id)!.serviceId);
    return { ok: true };
  });
  /** Mensagem silenciosa para o palco. Não é destrutiva (apagar = enviar vazio) e permitida em Safe Mode. */
  app.put('/api/stage/message', operatorOnly, async (req) => {
    const b = z.object({ text: z.string().max(240).nullable() }).parse(req.body);
    live.setStageMessage(b.text);
    return { message: live.currentStageMessage };
  });
  app.get('/api/stage/message', operatorOnly, async () => ({ message: live.currentStageMessage }));
  app.delete('/api/slides/:id', destructive, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const s = db.getSlide(id);
    if (!s) return reply.code(404).send({ error: 'not_found' });
    db.removeSlide(id); // a revisão no ar permanece disponível
    live.broadcastChanged('slides', s.serviceId);
    return reply.code(204).send();
  });

  app.get('/api/safe', localOperator, async () => safeNow());
  app.put('/api/safe', localOperator, async (req) => {
    const { manual } = z.object({ manual: z.boolean() }).parse(req.body);
    db.setSetting('safe.manual', manual);
    live.broadcastChanged('safe');
    return safeNow();
  });

  // ───────── Beamly Flow (momentos do culto) ─────────
  // Só o operador local: as notas dos momentos são privadas e nunca chegam ao Remote/Display.
  app.get('/api/services/:id/moments', localOperator, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!db.getService(id)) return reply.code(404).send({ error: 'not_found' });
    return db.listMoments(id);
  });
  app.post('/api/services/:id/moments', localOperator, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!db.getService(id)) return reply.code(404).send({ error: 'not_found' });
    const m = db.createMoment(id, MomentInput.parse(req.body));
    live.broadcastChanged('moments', id); live.broadcastChanged('slides', id);
    return reply.code(201).send(m);
  });
  app.patch('/api/moments/:id', localOperator, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!db.getMoment(id)) return reply.code(404).send({ error: 'not_found' });
    const m = db.updateMoment(id, MomentPatch.parse(req.body));
    live.broadcastChanged('moments', m.serviceId);
    return m;
  });
  app.put('/api/services/:id/moments/order', localOperator, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const { ids } = z.object({ ids: z.array(z.string()) }).parse(req.body);
    try { db.reorderMoments(id, ids); } catch { return reply.code(400).send({ error: 'reorder_mismatch' }); }
    live.broadcastChanged('moments', id); live.broadcastChanged('slides', id);
    return reply.code(204).send();
  });
  app.delete('/api/moments/:id', { onRequest: [loopbackOnly, need('operator'), unlessSafe] }, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const m = db.getMoment(id);
    if (!m) return reply.code(404).send({ error: 'not_found' });
    db.deleteMoment(id);
    live.broadcastChanged('moments', m.serviceId); live.broadcastChanged('slides', m.serviceId);
    return reply.code(204).send();
  });
  app.put('/api/slides/assign', localOperator, async (req, reply) => {
    const b = z.object({ momentId: z.string().nullable(), slideIds: z.array(z.string()).min(1).max(500) }).parse(req.body);
    try { db.assignSlides(b.momentId, b.slideIds); } catch (e) { return reply.code(400).send({ error: (e as Error).message }); }
    const sid = db.getSlide(b.slideIds[0]!)?.serviceId;
    live.broadcastChanged('moments', sid); live.broadcastChanged('slides', sid);
    return reply.code(204).send();
  });
  // Ao passar de um momento para outro, o anterior fica "concluído" (decidido aqui, não na interface).
  live.onSlideChange = (prev, next) => {
    if (!prev || !next) return;
    const pm = db.getSlide(prev)?.momentId ?? null;
    const nm = db.getSlide(next)?.momentId ?? null;
    const m = pm ? db.getMoment(pm) : null;
    const done = momentToCompleteOnLeave(pm, nm, m?.state);
    if (done && m) { db.updateMoment(done, { state: 'done' }); live.broadcastChanged('moments', m.serviceId); }
  };

  // ───────── Quick Find ─────────
  // Corpus em memória a partir da BD local (sem internet, sem índice a manter em sincronia).
  // Escala de uma igreja (milhares de slides) responde em milissegundos; ver teste de referência.
  app.get('/api/search', localOperator, async (req) => {
    const { q, limit, bible, loc: locParam } = z.object({ q: z.string().max(200).default(''), limit: z.coerce.number().int().min(1).max(50).default(20), bible: z.string().max(80).optional(), loc: z.string().max(8).optional() }).parse(req.query);
    type Doc = SearchDoc & { extra: Omit<SearchResult, 'id' | 'kind' | 'title' | 'snippet' | 'score'> };
    const docs: Doc[] = [];
    const services = db.listServices();
    for (const s of services) {
      docs.push({ id: `service:${s.id}`, kind: 'service', title: s.name, extra: { context: null, serviceId: s.id } });
      for (const sl of db.listSlides(s.id)) {
        const c = sl.content;
        docs.push({ id: `slide:${sl.id}`, kind: 'slide', title: (c.reference ?? c.text.split('\n')[0] ?? '').slice(0, 120), body: [c.reference, c.text].filter(Boolean).join('\n'), extra: { context: s.name, serviceId: s.id, slideId: sl.id } });
      }
    }
    for (const it of db.listLibrary()) {
      docs.push({ id: `lib:${it.id}`, kind: it.kind, title: it.title, body: it.contents.map((c) => [c.reference, c.text].filter(Boolean).join('\n')).join('\n'), extra: { context: null, libraryId: it.id } });
    }
    for (const sg of db.listSongs()) {
      docs.push({ id: `song:${sg.id}`, kind: 'song', title: sg.title, body: [sg.authors, ...sg.sections.map((x) => stripChords(x.text))].filter(Boolean).join('\n'), extra: { context: sg.authors || null, songId: sg.id } });
    }
    for (const m of db.listMedia()) docs.push({ id: `media:${m.hash}`, kind: 'media', title: m.originalName, extra: { context: null, hash: m.hash } });
    const found = searchDocs(docs, q, limit).map((h): SearchResult => ({
      id: h.doc.id, kind: h.doc.kind as SearchResult['kind'], title: h.doc.title, snippet: h.snippet, score: Math.round(h.score * 100) / 100, ...h.doc.extra,
    }));
    // Referência bíblica ("jo 3:16"): aparece primeiro, na tradução preferida (ou na do idioma, ou na primeira instalada).
    const parsedRef = parseReference(q);
    if (parsedRef.ok) {
      const all = db.listBibles();
      const loc = bibleLocale(db, locParam);
      const pick = all.find((t) => t.id === bible) ?? all.find((t) => t.language.toLowerCase().startsWith(loc.slice(0, 2))) ?? all[0];
      if (pick) {
        const r = resolveBible(db, q, [pick.id]);
        if (r.ok && r.per[0]!.verses.length > 0) {
          const verses = r.per[0]!.verses;
          const label = formatReference(r.ref, loc);
          found.unshift({ id: `bible:${pick.id}:${label}`, kind: 'bible', title: label, snippet: `${verses[0]!.text.slice(0, 140)}${verses.length > 1 ? ` (+${verses.length - 1})` : ''}`, context: pick.abbreviation, score: 999, bibleRef: label, translationId: pick.id });
        }
      }
    }
    return found;
  });

  registerBibleRoutes({ app, db, live, operatorOnly, heavy: destructive, destructive });
  registerSenseRoutes({ app, db, operatorOnly });
  registerProgramRoutes({ app, db, live, localOperator });
  registerSongRoutes({ app, db, live, operatorOnly, destructive });
  registerPexelsRoutes({ app, db, live, media, operatorOnly, destructive, fetchImpl: opts.pexelsFetch, defaultKey: opts.pexelsDefaultKey });
  registerTimerRoutes({ app, live, operatorOnly });

  // ───────── Esboço da pregação (tela do pastor) ─────────
  const outlineDto = () => { const o = live.outline(); return { text: o.text, page: o.page, total: o.pages.length }; };
  app.get('/api/outline', operatorOnly, async () => outlineDto());
  app.put('/api/outline', operatorOnly, async (req, reply) => {
    const b = z.object({ text: z.string().max(60_000) }).safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'bad_request' });
    live.setOutline({ text: b.data.text });
    return outlineDto();
  });
  // O palco só pode virar páginas: não lê o esboço por aqui nem muda o texto, e nada disto chega ao público.
  app.post('/api/outline/step', { onRequest: need('operator', 'stage') }, async (req, reply) => {
    const b = z.object({ delta: z.union([z.literal(1), z.literal(-1)]) }).safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'bad_request' });
    live.setOutline({ page: live.outline().page + b.data.delta });
    return reply.code(204).send();
  });

  // ───────── Ready Check ─────────
  app.get('/api/services/:id/ready', localOperator, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!db.getService(id)) return reply.code(404).send({ error: 'not_found' });
    const deep = z.object({ deep: z.enum(['0', '1']).optional() }).parse(req.query).deep === '1';
    const slides = db.listSlides(id).map((s) => ({ id: s.id, text: s.content.text, mediaId: s.content.backgroundMediaId }));
    const mediaState: Record<string, MediaState> = {};
    for (const hash of new Set(slides.map((s) => s.mediaId).filter((h): h is string => !!h))) {
      const row = db.getMedia(hash);
      mediaState[hash] = row ? await media.verify(hash, row.size, deep) : 'unregistered';
    }
    const disk = await statfs(opts.dataDir).then((s) => Number(s.bavail) * Number(s.bsize)).catch(() => null);
    const st = live.current;
    const report = evaluateReadiness({
      slides, media: mediaState, diskFreeBytes: disk, dbOk: db.quickCheck(),
      displayClients: live.countRole('display'), recoveryPending: !!st.recovery, onAir: !!st.live,
      remoteEnabled: lan.enabled, remoteClients: live.lanClientCount, deep,
    });
    return { ...report, checkedAt: new Date().toISOString() };
  });

  // ───────── Biblioteca ─────────
  app.get('/api/library', operatorOnly, async () => db.listLibrary());
  app.post('/api/library', operatorOnly, async (req, reply) => {
    const b = z.object({ kind: z.enum(['song', 'verse', 'topic', 'notice']), title: z.string().min(1).max(200), contents: z.array(SlideContent).min(1).max(100) }).parse(req.body);
    const item = db.saveLibraryItem(b);
    live.broadcastChanged('library');
    return reply.code(201).send(item);
  });
  app.delete('/api/library/:id', destructive, async (req, reply) => {
    db.deleteLibraryItem(idParam.parse(req.params).id);
    live.broadcastChanged('library');
    return reply.code(204).send();
  });

  // ───────── Media (armazenada localmente, por hash) ─────────
  app.get('/api/media', operatorOnly, async () => db.listMedia());
  app.post('/api/media', { ...operatorOnly, bodyLimit: 60 * 1024 * 1024 }, async (req, reply) => {
    const buf = req.body as Buffer;
    if (!Buffer.isBuffer(buf) || buf.length === 0) return reply.code(400).send({ error: 'empty' });
    if (!sniffMime(buf)) return reply.code(415).send({ error: 'unsupported_media' });
    const name = decodeURIComponent(String(req.headers['x-filename'] ?? 'ficheiro')).slice(0, 200);
    const stored = media.put(buf);
    db.registerMedia({ ...stored, originalName: name });
    live.broadcastChanged('media');
    return reply.code(201).send({ hash: stored.hash, mime: stored.mime, size: stored.size });
  });
  app.get('/media/:hash', { onRequest: need('operator', 'remote', 'stage', 'display', 'viewer') }, async (req, reply) => {
    const { hash } = z.object({ hash: z.string().regex(/^[a-f0-9]{64}$/) }).parse(req.params);
    const row = db.getMedia(hash);
    if (!row || !media.has(hash)) return reply.code(404).send({ error: 'not_found' });
    reply.header('Content-Type', row.mime).header('Cache-Control', 'private, max-age=31536000, immutable');
    const total = media.size(hash);
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
    if (range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : Math.max(0, total - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), total - 1) : total - 1;
      if (start > end || start >= total) return reply.code(416).header('Content-Range', `bytes */${total}`).send();
      return reply.code(206).header('Content-Range', `bytes ${start}-${end}/${total}`).header('Accept-Ranges', 'bytes')
        .header('Content-Length', end - start + 1).send(media.stream(hash, { start, end }));
    }
    return reply.header('Accept-Ranges', 'bytes').header('Content-Length', total).send(media.stream(hash));
  });

  // ───────── Dispositivos ─────────
  app.get('/api/devices', operatorOnly, async () => {
    const online = live.connectedDeviceIds();
    return db.listDevices().map((d) => ({ ...d, online: online.has(d.id) }));
  });
  app.post('/api/devices/pair', operatorOnly, async (req) => {
    const b = z.object({ role: z.enum(['remote', 'stage', 'display', 'viewer']), name: z.string().min(1).max(80) }).parse(req.body);
    return db.createPairing(b.role, b.name, 120, b.role === 'remote' ? db.getSetting('remote.sessionHours', DEFAULT_REMOTE_HOURS) : null);
  });
  app.patch('/api/devices/:id', operatorOnly, async (req) => {
    db.renameDevice(idParam.parse(req.params).id, nameBody.parse(req.body).name);
    live.broadcastChanged('devices');
    return { ok: true };
  });
  app.delete('/api/devices/:id', operatorOnly, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (id === req.device!.id) return reply.code(400).send({ error: 'cannot_revoke_self' });
    db.revokeDevice(id);
    live.dropDevice(id);
    live.broadcastChanged('devices');
    return reply.code(204).send();
  });

  // ───────── Ecrãs de palco na rede ─────────
  /** Só os emparelhados: as janelas deste computador ('Palco (local)') já são geridas monitor a monitor. */
  const stageDevices = () => db.listDevices().filter((d) => d.role === 'stage' && !d.revokedAt && d.name !== LOCAL_STAGE_NAME);
  app.get('/api/stage/screens', operatorOnly, async () => {
    const online = live.connectedDeviceIds();
    return stageDevices().map((d) => ({ id: d.id, name: d.name, online: online.has(d.id), layout: live.stageLayoutOf(d.id) }));
  });
  app.post('/api/stage/screens/:id/layout', operatorOnly, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const { layout } = z.object({ layout: z.enum(STAGE_LAYOUT_IDS) }).parse(req.body);
    if (!stageDevices().some((d) => d.id === id)) return reply.code(404).send({ error: 'not_found' });
    live.setStageLayout(id, layout);
    return reply.code(204).send();
  });

  // ───────── Definições ─────────
  app.get('/api/settings/:key', operatorOnly, async (req, reply) => {
    const { key } = z.object({ key: z.string() }).parse(req.params);
    if (!SETTING_KEYS.has(key)) return reply.code(404).send({ error: 'unknown_setting' });
    return { value: db.getSetting(key, null) };
  });
  app.put('/api/settings/:key', operatorOnly, async (req, reply) => {
    const { key } = z.object({ key: z.string() }).parse(req.params);
    if (!SETTING_KEYS.has(key)) return reply.code(404).send({ error: 'unknown_setting' });
    const safe = safeNow();
    if (safe.active && !SAFE_EDITABLE_SETTINGS.has(key)) return reply.code(423).send({ error: 'safe_mode', reason: safe.reason });
    const value = z.object({ value: z.unknown() }).parse(req.body).value;
    // Atalhos: só um objeto pequeno (o cliente valida o conteúdo ao ler; aqui só se impede lixo enorme).
    if (key === 'shortcuts' && value !== null && (typeof value !== 'object' || Array.isArray(value) || JSON.stringify(value).length > 2000)) return reply.code(400).send({ error: 'bad_request' });
    if (key === 'profile') {
      const prof = Profile.safeParse(value);
      if (!prof.success || (prof.data.logo && !db.getMedia(prof.data.logo)?.mime.startsWith('image/'))) return reply.code(400).send({ error: 'bad_request' });
      db.setSetting(key, prof.data);
      live.broadcastState(); // a tela de projeção mostra logo o novo logótipo
      return { ok: true };
    }
    db.setSetting(key, value);
    return { ok: true };
  });

  // ───────── Remote (listener de rede opcional) ─────────
  const lanSockets = new Set<Socket>();
  let lanServer: http.Server | null = null;
  let lanPort = 0;

  const lan = {
    get enabled() { return lanServer !== null; },
    get port() { return lanPort; },
    async enable(): Promise<number> {
      if (lanServer) return lanPort;
      const srv = http.createServer((req, res) => app.routing(req, res));
      // WebSocket: o handler do Fastify escuta 'upgrade' no servidor principal; reencaminhamos.
      srv.on('upgrade', (req, socket, head) => app.server.emit('upgrade', req, socket, head));
      srv.on('connection', (s) => { lanSockets.add(s); s.on('close', () => lanSockets.delete(s)); });
      const listen = (p: number) => new Promise<void>((resolve, reject) => { srv.once('error', reject); srv.listen(p, '0.0.0.0', () => { srv.off('error', reject); resolve(); }); });
      try { await listen(opts.lanPort ?? 47471); }
      catch (e) { if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE') await listen(0); else throw e; }
      lanServer = srv;
      lanPort = (srv.address() as { port: number }).port;
      db.setSetting('remote.enabled', true);
      return lanPort;
    },
    /** Desligar por escolha do utilizador (persiste). */
    async disable() { db.setSetting('remote.enabled', false); await stopListener(); },
  };
  /** Parar o listener sem alterar a preferência (usado ao encerrar o servidor). */
  async function stopListener() {
    const srv = lanServer; lanServer = null;
    live.dropLan();
    for (const s of lanSockets) s.destroy();
    if (srv) await new Promise<void>((r) => srv.close(() => r()));
  }
  /** URL de emparelhamento: o código vai no fragmento (#) e o layout do palco na query (nunca segredos na query). */
  const urls = (code?: string, role: 'remote' | 'stage' = 'remote', layout?: string) => lanAddresses().map((a) => ({
    ...a, url: `http://${a.ip}:${lanPort}/${role}/${role === 'stage' && layout ? `?layout=${layout}` : ''}${code ? `#${code}` : ''}`,
  }));

  app.get('/api/remote/info', localOperator, async () => ({
    enabled: lan.enabled, port: lanPort, addresses: lanAddresses(), sessionHours: db.getSetting('remote.sessionHours', DEFAULT_REMOTE_HOURS),
  }));
  app.post('/api/remote/enable', localOperator, async (req, reply) => {
    const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
    // Desligar o Remote a meio do culto deixa os telemóveis sem controlo: bloqueado em Safe Mode. Ligar é seguro.
    const safe = safeNow();
    if (!enabled && lan.enabled && safe.active) return reply.code(423).send({ error: 'safe_mode', reason: safe.reason });
    if (enabled) await lan.enable(); else await lan.disable();
    live.broadcastChanged('devices');
    return { enabled: lan.enabled, port: lanPort, addresses: lanAddresses() };
  });
  app.post('/api/remote/pair', localOperator, async (req, reply) => {
    if (!lan.enabled) return reply.code(409).send({ error: 'remote_disabled' });
    const b = z.object({
      name: z.string().min(1).max(80).default('Remote'), hours: z.number().int().min(1).max(72).optional(),
      /** `stage` emparelha um monitor de palco (só leitura); por omissão, um telemóvel de controlo */
      role: z.enum(['remote', 'stage']).default('remote'), layout: z.enum(STAGE_LAYOUT_IDS).optional(),
    }).parse(req.body ?? {});
    const hours = b.hours ?? db.getSetting('remote.sessionHours', DEFAULT_REMOTE_HOURS);
    const p = db.createPairing(b.role, b.name, 120, hours);
    return { ...p, role: b.role, sessionHours: hours, urls: urls(p.code, b.role, b.layout) };
  });
  app.get('/api/remote/diagnostics', localOperator, async () => {
    const addresses = lanAddresses();
    let selfCheck: 'ok' | 'failed' | 'off' = 'off';
    if (lan.enabled && addresses[0]) {
      selfCheck = await fetch(`http://${addresses[0].ip}:${lanPort}/healthz`, { signal: AbortSignal.timeout(2000) }).then((r) => (r.ok ? 'ok' : 'failed')).catch(() => 'failed');
    }
    const online = live.connectedDeviceIds();
    const remotes = db.listDevices().filter((d) => d.role === 'remote' && !d.revokedAt).map((d) => ({ id: d.id, name: d.name, online: online.has(d.id), lastSeenAt: d.lastSeenAt, expiresAt: d.expiresAt }));
    return { enabled: lan.enabled, port: lanPort, addresses, selfCheck, lanClients: live.lanClientCount, remotes };
  });

  // ───────── Apps estáticas ─────────
  for (const [name, root] of Object.entries(opts.webRoots ?? {})) {
    if (!root || !existsSync(root)) continue;
    await app.register(fastifyStatic, { root, prefix: `/${name}/`, decorateReply: false, index: ['index.html'], cacheControl: false });
  }
  app.get('/', async (_req, reply) => reply.redirect('/studio/'));

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    if (err instanceof z.ZodError) return reply.code(400).send({ error: 'validation', issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    const status = err.statusCode && err.statusCode < 500 ? err.statusCode : 500;
    return reply.code(status).send({ error: status === 500 ? 'internal' : err.message });
  });

  // ───────── Arranque ─────────
  const listen = async (port: number) => app.listen({ host, port });
  try { await listen(opts.port ?? 0); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE' && opts.port) await listen(0); else throw e; }
  const addr = app.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  if (db.getSetting('remote.enabled', false)) await lan.enable().catch(() => {});

  telemetry.start();
  activation.start();

  return {
    url: `http://127.0.0.1:${port}`, port, host, db, live, media,
    issueDevice: (role, name, ttlHours) => db.createDevice(role, name, ttlHours ?? null),
    lan,
    close: async () => { telemetry.stop(); activation.stop(); await stopListener().catch(() => {}); live.closeAll(); await app.close(); db.close(); },
  };
}
