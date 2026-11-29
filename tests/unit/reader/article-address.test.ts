import { describe, expect, it } from 'vitest';

import { articleAddress, opensDeckByDefault } from '@/components/reader/article-address';

const base = '/p/hello';
const a = (mode: 'deck' | 'read' | 'listen', pathname: string, search = '', hasDeck = true) => articleAddress({ base, mode, hasDeck, pathname, search });

describe('articleAddress (SMA-65)', () => {
  it('the deck: both the plain and the /tldr address already open it — never rewritten', () => {
    expect(a('deck', '/p/hello')).toBeNull();
    expect(a('deck', '/p/hello/tldr')).toBeNull();
    expect(a('deck', '/p/hello/tldr/')).toBeNull();
    expect(a('deck', '/p/hello/listen')).toBe('/p/hello');
    expect(a('deck', '/p/hello', '?read')).toBe('/p/hello'); // came back to the deck from Read
  });

  it('Read after the deck: asks for it explicitly with ?read, keeping other params', () => {
    expect(a('read', '/p/hello')).toBe('/p/hello?read');
    expect(a('read', '/p/hello/tldr')).toBe('/p/hello?read');
    expect(a('read', '/p/hello', '?utm_source=x')).toBe('/p/hello?utm_source=x&read');
    expect(a('read', '/p/hello', '?read')).toBeNull();
  });

  it('an article without a deck: plain IS Read', () => {
    expect(a('read', '/p/hello', '', false)).toBeNull();
    expect(a('read', '/p/hello/tldr', '', false)).toBe('/p/hello');
    expect(a('read', '/p/hello', '?read', false)).toBe('/p/hello');
  });

  it('Listen has its own address', () => {
    expect(a('listen', '/p/hello')).toBe('/p/hello/listen');
    expect(a('listen', '/p/hello/listen')).toBeNull();
    expect(a('listen', '/p/hello', '?read')).toBe('/p/hello/listen');
  });
});

describe('opensDeckByDefault', () => {
  it('opens the deck when there is one and Read was not asked for', () => {
    expect(opensDeckByDefault(true, {})).toBe(true);
    expect(opensDeckByDefault(true, { read: '' })).toBe(false);
    expect(opensDeckByDefault(true, { utm_source: 'x' })).toBe(true);
    expect(opensDeckByDefault(false, {})).toBe(false);
  });
});
