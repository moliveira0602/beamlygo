/**
 * Processo do servidor local (utilityProcess). Isolado do processo principal:
 * se o servidor falhar, a aplicação reinicia-o sem perder a janela.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importLegacyV0, type BeamlyDb } from '@beamly/database';
import { installBundledBibles, startLocalServer, type LocalServer } from '@beamly/local-server';
import type { Role } from '@beamly/protocol';
import { downloadPublic } from './public-download';
import supabase from '../../../../supabase/config.public.json';

const port = (process as unknown as { parentPort: { postMessage(m: unknown): void; on(ev: 'message', cb: (e: { data: any }) => void): void } }).parentPort;
const { BEAMLY_DATA_DIR, BEAMLY_VERSION, BEAMLY_WEB_ROOT, BEAMLY_PORT, BEAMLY_LAN_PORT } = process.env as Record<string, string | undefined>;

let server: LocalServer;

async function downloadBackground(url: string): Promise<string | null> {
  const buf = await downloadPublic(url, 25 * 1024 * 1024);
  if (!buf) return null;
  try {
    const stored = server.media.put(buf);
    server.db.registerMedia({ ...stored, originalName: new URL(url).pathname.split('/').pop() || 'importado' });
    return stored.hash;
  } catch { return null; }
}

function replaceDevice(db: BeamlyDb, role: Role, name: string) {
  // Um único dispositivo "Studio"/"Display (local)": revoga anteriores para não acumular tokens órfãos.
  for (const d of db.listDevices()) if (d.role === role && d.name === name && !d.revokedAt) db.revokeDevice(d.id);
  return db.createDevice(role, name);
}

async function main() {
  const root = BEAMLY_WEB_ROOT!;
  server = await startLocalServer({
    dataDir: BEAMLY_DATA_DIR!, version: BEAMLY_VERSION ?? '0.0.0', port: BEAMLY_PORT !== undefined ? Number(BEAMLY_PORT) : 47470,
    lanPort: BEAMLY_LAN_PORT !== undefined ? Number(BEAMLY_LAN_PORT) : 47471,
    pexelsDefaultKey: process.env.BEAMLY_NO_DEFAULT_PEXELS_KEY ? undefined : readDefaultPexelsKey(join(root, 'secrets', 'pexels.key')),
    // Os testes automáticos nunca falam com o projeto real nem mostram o pedido de autorização.
    telemetry: process.env.BEAMLY_E2E ? testCloud() : supabase,
    webRoots: { studio: join(root, 'studio'), display: join(root, 'display'), remote: join(root, 'remote'), stage: join(root, 'stage') },
  });
  port.on('message', async (e) => {
    const m = e.data;
    try {
      if (m.type === 'issue') {
        const r = replaceDevice(server.db, m.role, m.name);
        port.postMessage({ type: 'reply', rid: m.rid, ok: true, token: r.token, deviceId: r.device.id });
      } else if (m.type === 'import-v0') {
        const report = await importLegacyV0(server.db, m.dir, downloadBackground);
        server.live.broadcastChanged('services'); server.live.broadcastChanged('library'); server.live.broadcastChanged('media');
        port.postMessage({ type: 'reply', rid: m.rid, ok: true, report });
      } else if (m.type === 'shutdown') {
        await server.close(); process.exit(0);
      }
    } catch (err) {
      port.postMessage({ type: 'reply', rid: m.rid, ok: false, error: String(err) });
    }
  });
  // Nos testes automáticos, a visita guiada só aparece quando é ela que se está a testar.
  if (process.env.BEAMLY_E2E && !process.env.BEAMLY_E2E_TOUR) server.db.setSetting('app.tour', true);
  port.postMessage({ type: 'ready', url: server.url, port: server.port });
  // Bíblias de domínio público incluídas: instaladas uma só vez, depois do arranque (nunca atrasam o Studio).
  if (!process.env.BEAMLY_NO_BUNDLED_BIBLES) {
    setTimeout(() => {
      const r = installBundledBibles(server.db, join(root, 'bibles'));
      for (const e of r.errors) process.stderr.write(`bundled bible: ${e}\n`);
      if (r.installed.length) server.live.broadcastChanged('bible');
    }, 1500);
  }
}

/** Nos testes automáticos: um servidor falso, se indicado; senão, sem ativação nem envio de estado. */
function testCloud() {
  const url = process.env.BEAMLY_E2E_CLOUD;
  return url ? { url, publishableKey: 'teste', site: url } : undefined;
}

/** Chave Pexels por defeito, embutida na build a partir de um ficheiro local fora do Git (opcional). */
function readDefaultPexelsKey(file: string): string | undefined {
  try { return readFileSync(file, 'utf8').trim() || undefined; } catch { return undefined; }
}

main().catch((err) => { port.postMessage({ type: 'fatal', error: String(err?.stack ?? err) }); process.exit(1); });
