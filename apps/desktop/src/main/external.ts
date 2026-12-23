/**
 * Endereços que a app aceita abrir no navegador do sistema (crédito aos fotógrafos e página da chave da Pexels).
 * Tudo o resto é recusado: o renderer não pode mandar abrir um sítio arbitrário.
 */
const ALLOWED_HOSTS = new Set(['www.pexels.com', 'pexels.com']);

export function safeExternalUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 500) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || !ALLOWED_HOSTS.has(u.hostname) || u.username || u.password || u.port) return null;
    return u.toString();
  } catch { return null; }
}
