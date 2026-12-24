import { networkInterfaces } from 'node:os';

export function localAddresses(): Set<string> {
  const out = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
  for (const list of Object.values(networkInterfaces())) {
    for (const n of list ?? []) if (n.family === 'IPv4') out.add(n.address);
  }
  return out;
}

export function hostnameOf(hostHeader: string | undefined): string | null {
  if (!hostHeader) return null;
  const m = /^(\[[^\]]+\]|[^:]+)(?::\d+)?$/.exec(hostHeader);
  return m ? m[1]!.toLowerCase() : null;
}

/**
 * Proteção contra DNS rebinding: o cabeçalho Host tem de ser um endereço desta máquina.
 */
export function isAllowedHost(hostHeader: string | undefined, allowed: Set<string>): boolean {
  const h = hostnameOf(hostHeader);
  return !!h && allowed.has(h);
}

/**
 * Proteção contra CSRF/CSWSH: se o pedido traz `Origin` (browsers trazem sempre em WS e POST),
 * tem de ser a mesma origem do servidor. Clientes não-browser (sem Origin) dependem do token.
 */
export function isSameOrigin(origin: string | undefined, hostHeader: string | undefined): boolean {
  if (origin === undefined) return true;
  try {
    const u = new URL(origin);
    return u.host.toLowerCase() === (hostHeader ?? '').toLowerCase() && (u.protocol === 'http:' || u.protocol === 'https:');
  } catch {
    return false;
  }
}

export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

export interface LanAddress { ip: string; iface: string }

/** Endereços IPv4 privados desta máquina (candidatos ao URL do Remote), por ordem de preferência. */
export function lanAddresses(): LanAddress[] {
  const out: LanAddress[] = [];
  for (const [iface, list] of Object.entries(networkInterfaces())) {
    for (const n of list ?? []) {
      if (n.family !== 'IPv4' || n.internal || n.address.startsWith('169.254.')) continue;
      out.push({ ip: n.address, iface });
    }
  }
  const rank = (ip: string) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
  return out.sort((a, b) => rank(a.ip) - rank(b.ip) || a.iface.localeCompare(b.iface));
}

export const isLoopbackAddress = (a: string | undefined) => !a || a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';

/** Pedidos vindos da rede só podem tocar nisto (defesa em profundidade além dos papéis). */
export function isLanAllowedRoute(method: string, path: string): boolean {
  if (path === '/healthz' || path === '/ws' || path === '/api/me' || path === '/api/pair/redeem' || path === '/api/logout') return true;
  if (/^\/(remote|display|stage)\//.test(path) || path === '/remote' || path.startsWith('/media/')) return true;
  if (method === 'POST' && path === '/api/outline/step') return true;
  if (method === 'GET' && /^\/api\/services(\/[^/]+\/slides)?$/.test(path)) return true;
  return false;
}

/** CSP das páginas da app: tudo local, sem scripts inline, sem recursos externos. */
export function buildCsp(host: string | undefined): string {
  const h = hostnameOf(host) ? host!.toLowerCase() : '127.0.0.1';
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'", // só atributos style dinâmicos; sem <style> remoto
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self'",
    "manifest-src 'self'",
    // 'self' não cobre ws:// em Safari antigo (iOS): lista explícita do próprio host.
    `connect-src 'self' ws://${h} wss://${h}`,
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}
