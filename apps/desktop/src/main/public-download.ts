/**
 * Descarrega um fundo referido num ficheiro importado. O endereço vem desse ficheiro, por isso:
 * só https, nunca para este computador nem para a rede interna (em cada redirecionamento), e com limite.
 */
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const blocked = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3]] as const) blocked.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) blocked.addSubnet(net, bits, 'ipv6');

export interface DownloadDeps { fetch?: typeof fetch; resolve?: (host: string) => Promise<string[]> }

async function isPublic(url: URL, resolve: NonNullable<DownloadDeps['resolve']>): Promise<boolean> {
  if (url.protocol !== 'https:') return false;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [host] : await resolve(host);
  return addresses.length > 0 && addresses.every((a) => !blocked.check(a, isIP(a) === 6 ? 'ipv6' : 'ipv4'));
}

export async function downloadPublic(start: string, limit: number, deps: DownloadDeps = {}): Promise<Buffer | null> {
  const doFetch = deps.fetch ?? fetch;
  const resolve = deps.resolve ?? (async (h: string) => (await lookup(h, { all: true })).map((a) => a.address));
  const signal = AbortSignal.timeout(15_000);
  try {
    let url = new URL(start);
    for (let hop = 0; hop < 4; hop++) {
      if (!(await isPublic(url, resolve))) return null;
      const res = await doFetch(url.href, { signal, redirect: 'manual' });
      const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (next) { url = new URL(next, url); continue; }
      if (!res.ok || !res.body) return null;
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        size += chunk.length;
        if (size > limit) return null;
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    }
    return null;
  } catch { return null; }
}
