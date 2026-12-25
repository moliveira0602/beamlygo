/**
 * Estado desta instalação, enviado ao Supabase SÓ com autorização da igreja.
 * Vai apenas informação técnica (e, se escolhido à parte, o nome e contacto do perfil).
 * Nunca sai conteúdo de cultos, slides, letras ou notas. Sem internet, falha em silêncio.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { statfs } from 'node:fs/promises';
import { arch, platform, release } from 'node:os';
import type { BeamlyDb } from '@beamly/database';
import type { MediaStore } from './media.ts';

export interface TelemetryConfig { url: string; publishableKey: string }
interface State { decided: boolean; enabled: boolean; shareIdentity: boolean; installationId: string; secret: string; lastSentAt: string | null; lastError: string | null }

export interface TelemetryDeps {
  db: BeamlyDb;
  media: MediaStore;
  dataDir: string;
  version: string;
  live: { countRole(role: 'display'): number; readonly lanClientCount: number; readonly current: { recovery?: unknown } };
  config?: TelemetryConfig;
  fetch?: typeof fetch;
}

const KEY = 'telemetry';
const GB = 1024 ** 3;

export function createTelemetry(deps: TelemetryDeps) {
  const { db, config } = deps;
  const configured = !!config?.url && !!config.publishableKey;
  const startedAt = Date.now();
  const load = (): State => db.getSetting<State | null>(KEY, null)
    ?? { decided: false, enabled: false, shareIdentity: false, installationId: randomUUID(), secret: randomBytes(32).toString('hex'), lastSentAt: null, lastError: null };
  const save = (s: State) => { db.setSetting(KEY, s); return s; };

  async function report(shareIdentity: boolean) {
    const media = db.listMedia();
    let missing = 0;
    for (const m of media) if ((await deps.media.verify(m.hash, m.size, false)) !== 'ok') missing++;
    const disk = await statfs(deps.dataDir).then((s) => Number(s.bavail) * Number(s.bsize)).catch(() => null);
    const dbOk = db.quickCheck();
    const issues: string[] = [];
    if (!dbOk) issues.push('db_integrity');
    if (disk !== null && disk < GB) issues.push('disk_critical');
    else if (disk !== null && disk < 5 * GB) issues.push('disk_low');
    if (missing) issues.push('media_missing');
    if (deps.live.current.recovery) issues.push('recovery_pending');
    const health = issues.some((i) => i === 'db_integrity' || i === 'disk_critical') ? 'critical' : issues.length ? 'attention' : 'ok';
    const profile = db.getSetting<Record<string, string> | null>('profile', null) ?? {};
    return {
      appVersion: deps.version, platform: platform(), osRelease: release(), arch: arch(),
      locale: db.getSetting('locale', 'pt-PT'), usageMode: profile.mode ?? 'church', health, issues,
      metrics: {
        services: db.listServices().length, songs: db.listLibrary().filter((i) => i.kind === 'song').length,
        media: media.length, mediaMissing: missing, ...(disk === null ? {} : { diskFreeGb: Math.round((disk / GB) * 10) / 10 }),
        displays: deps.live.countRole('display'), remoteClients: deps.live.lanClientCount,
        uptimeMinutes: Math.round((Date.now() - startedAt) / 60_000),
      },
      ...(shareIdentity ? { churchName: profile.name ?? '', city: profile.city ?? '', contactName: profile.responsible ?? '', contactEmail: profile.email ?? '' } : {}),
    };
  }

  async function rpc(name: string, body: unknown) {
    const res = await (deps.fetch ?? fetch)(`${config!.url.replace(/\/$/, '')}/rest/v1/rpc/${name}`, {
      method: 'POST', headers: { apikey: config!.publishableKey, 'content-type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  }

  // um pedido de cada vez: "apagar" espera pelo envio em curso, e o envio seguinte já vê o envio desligado
  let queue: Promise<unknown> = Promise.resolve();
  function inTurn<T>(job: () => Promise<T>): Promise<T> {
    const next = queue.then(job);
    queue = next.catch(() => {});
    return next;
  }
  const send = () => inTurn(sendNow);

  async function sendNow(): Promise<void> {
    const s = load();
    if (!configured || !s.enabled) return;
    let error: string | null = null;
    try { await rpc('report_status', { p_id: s.installationId, p_secret: s.secret, p_report: await report(s.shareIdentity) }); }
    catch (e) { error = e instanceof Error ? e.message : 'error'; }
    const now = load();
    save({ ...now, lastError: error, lastSentAt: error ? now.lastSentAt : new Date().toISOString() });
  }

  const status = () => {
    const s = load();
    return { configured, decided: s.decided, enabled: s.enabled, shareIdentity: s.shareIdentity, installationId: s.enabled ? s.installationId : null, lastSentAt: s.lastSentAt, lastError: s.lastError };
  };

  let timers: NodeJS.Timeout[] = [];
  return {
    status,
    send,
    report,
    async set(enabled: boolean, shareIdentity: boolean) {
      save({ ...load(), decided: true, enabled, shareIdentity });
      if (enabled) await send();
      return status();
    },
    /** Apaga no servidor tudo o que esta instalação enviou e desliga o envio. */
    forget() {
      return inTurn(async () => {
        const s = load();
        if (configured) await rpc('forget_installation', { p_id: s.installationId, p_secret: s.secret });
        save({ ...s, decided: true, enabled: false, lastSentAt: null, lastError: null });
        return status();
      });
    },
    start() {
      if (!configured) return;
      timers = [setTimeout(() => void send().catch(() => {}), 20_000), setInterval(() => void send().catch(() => {}), 10 * 60_000)];
      for (const t of timers) t.unref();
    },
    stop() { for (const t of timers) clearTimeout(t); timers = []; },
  };
}
