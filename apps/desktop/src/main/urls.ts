/** Comparação de origens pelo endereço interpretado: um prefixo aceitaria "http://127.0.0.1.exemplo.com". */
export function sameOrigin(url: string, origin: string): boolean {
  try { return new URL(url).origin === new URL(origin).origin; } catch { return false; }
}

/** Pedidos que as janelas da aplicação podem fazer. */
export function isLocalRequest(url: string, origin: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol === 'devtools:' || u.protocol === 'data:' || u.protocol === 'blob:') return true;
    if ((u.protocol === 'http:' || u.protocol === 'ws:') && u.hostname === '127.0.0.1') return true;
    return sameOrigin(url, origin);
  } catch { return false; }
}
