import { describe, it, expect } from 'vitest';
import { normalizeAddress, isWebUrl, prettyUrl } from './address';

describe('normalizeAddress', () => {
  it('keeps explicit URLs', () => {
    expect(normalizeAddress('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
    expect(normalizeAddress('http://example.com')).toBe('http://example.com');
  });
  it('adds https to bare domains', () => {
    expect(normalizeAddress('example.com')).toBe('https://example.com');
    expect(normalizeAddress('docs.example.com/guide')).toBe('https://docs.example.com/guide');
  });
  it('uses http for local hosts', () => {
    expect(normalizeAddress('localhost:3000')).toBe('http://localhost:3000');
    expect(normalizeAddress('127.0.0.1:8080/x')).toBe('http://127.0.0.1:8080/x');
  });
  it('searches for phrases without a domain', () => {
    expect(normalizeAddress('weather in prague')).toBe('https://duckduckgo.com/?q=weather%20in%20prague');
    expect(normalizeAddress('hello')).toBe('https://duckduckgo.com/?q=hello');
  });
  it('uses the configured search engine', () => {
    expect(normalizeAddress('prague weather', 'google')).toBe('https://www.google.com/search?q=prague%20weather');
    expect(normalizeAddress('prague weather', 'brave')).toBe('https://search.brave.com/search?q=prague%20weather');
    expect(normalizeAddress('prague weather', 'bing')).toBe('https://www.bing.com/search?q=prague%20weather');
    expect(normalizeAddress('prague weather', 'startpage')).toBe('https://www.startpage.com/sp/search?query=prague%20weather');
    // Real URLs and bare domains are unaffected by the engine choice.
    expect(normalizeAddress('example.com', 'google')).toBe('https://example.com');
  });
  it('returns null for empty input', () => {
    expect(normalizeAddress('   ')).toBeNull();
  });
});

describe('isWebUrl / prettyUrl', () => {
  it('only allows http(s)', () => {
    expect(isWebUrl('https://example.com')).toBe(true);
    expect(isWebUrl('file:///c:/secret.txt')).toBe(false);
    expect(isWebUrl('javascript:alert(1)')).toBe(false);
    expect(isWebUrl('nonsense')).toBe(false);
  });
  it('shortens display form', () => {
    expect(prettyUrl('https://example.com/')).toBe('example.com');
    expect(prettyUrl('https://example.com/a?b=1#c')).toBe('example.com/a?b=1#c');
  });
});
