import { describe, expect, it } from 'vitest';
import { safeExternalUrl } from '../src/main/external';

describe('safeExternalUrl', () => {
  it('aceita só páginas https da Pexels', () => {
    expect(safeExternalUrl('https://www.pexels.com/api/')).toBe('https://www.pexels.com/api/');
    expect(safeExternalUrl('https://www.pexels.com/@alguem')).toBe('https://www.pexels.com/@alguem');
    expect(safeExternalUrl('https://pexels.com/photo/foto-1/')).toBe('https://pexels.com/photo/foto-1/');
  });
  it('recusa tudo o resto', () => {
    for (const u of ['http://www.pexels.com/', 'https://pexels.com.evil.example/', 'https://evil.example/?https://www.pexels.com/', 'https://user:pw@www.pexels.com/', 'https://www.pexels.com:8443/',
      'file:///etc/passwd', 'javascript:alert(1)', 'https://images.pexels.com/photos/1/x.jpeg', 'não é um url', '', null, undefined, 42, `https://www.pexels.com/${'a'.repeat(600)}`])
      expect(safeExternalUrl(u), String(u)).toBeNull();
  });
});
