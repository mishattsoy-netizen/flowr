import { describe, expect, it } from 'vitest';
import { resolveMediaSrc } from './mediaSrc';

describe('resolveMediaSrc', () => {
  it('routes vault-relative note assets through the attachments endpoint', () => {
    expect(resolveMediaSrc('assets/showcase-figure.jpg')).toBe(
      '/api/vault/attachments?path=assets%2Fshowcase-figure.jpg',
    );
    expect(resolveMediaSrc('./assets/a b.png')).toBe(
      '/api/vault/attachments?path=assets%2Fa%20b.png',
    );
  });

  it('leaves absolute, data, blob and remote URLs untouched', () => {
    for (const url of [
      'https://example.com/pic.png',
      'http://example.com/pic.png',
      'data:image/png;base64,AAAA',
      'blob:http://localhost/abc',
      '/api/vault/attachments?path=assets%2Fx.png',
    ]) {
      expect(resolveMediaSrc(url)).toBe(url);
    }
    expect(resolveMediaSrc(undefined)).toBe('');
    expect(resolveMediaSrc('  ')).toBe('');
  });
});
