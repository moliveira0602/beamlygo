import { describe, expect, it } from 'vitest';
import { downloadPublic } from '../src/main/public-download';
import { isLocalRequest, sameOrigin } from '../src/main/urls';

const origin = 'http://127.0.0.1:4700';

describe('origens das janelas', () => {
  it('compara o endereço inteiro, não o começo', () => {
    expect(sameOrigin(`${origin}/studio/`, origin)).toBe(true);
    for (const bad of ['http://127.0.0.1:47001/', 'http://127.0.0.1.example.com/', 'http://127.0.0.1:4700@example.com/', 'nada']) expect(sameOrigin(bad, origin)).toBe(false);
    expect(isLocalRequest('ws://127.0.0.1:4700/ws', origin)).toBe(true);
    expect(isLocalRequest('http://127.0.0.1.example.com/x', origin)).toBe(false);
    expect(isLocalRequest('https://example.com/', origin)).toBe(false);
  });
});

describe('descarregar fundos de um ficheiro importado', () => {
  const resolve = async (h: string) => (h === 'interno.example' ? ['192.168.1.1'] : ['93.184.216.34']);
  const run = (url: string, reply: (u: string) => Response, limit = 100) => {
    const asked: string[] = [];
    const fetch = (async (u: string) => { asked.push(u); return reply(u); }) as unknown as typeof globalThis.fetch;
    return downloadPublic(url, limit, { fetch, resolve }).then((body) => ({ body, asked }));
  };
  it('descarrega de um endereço público', async () => {
    expect((await run('https://publico.example/a.jpg', () => new Response('ola'))).body?.toString()).toBe('ola');
  });
  it('não pede nada à rede interna, nem por redirecionamento', async () => {
    for (const url of ['http://publico.example/a', 'https://127.0.0.1/a', 'https://[::1]/a', 'https://[::ffff:10.0.0.1]/a', 'https://interno.example/a'])
      expect((await run(url, () => new Response('x'))).asked).toEqual([]);
    const r = await run('https://publico.example/a', () => new Response(null, { status: 302, headers: { location: 'https://interno.example/admin' } }));
    expect(r.body).toBeNull();
    expect(r.asked).toHaveLength(1);
  });
  it('desiste quando passa o limite', async () => {
    expect((await run('https://publico.example/a', () => new Response('x'.repeat(200)))).body).toBeNull();
  });
});
