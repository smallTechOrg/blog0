import { describe, expect, it } from 'vitest';

import { articleAddress, legacyReadTarget, modeHref, type ArticleMode } from '@/components/reader/article-address';
import { plainModeOf } from '@/lib/opens-in';

const base = '/p/hello';
const a = (mode: ArticleMode, pathname: string, search = '', plain: ArticleMode = 'deck') => articleAddress({ base, mode, plain, pathname, search });

describe('articleAddress (SMA-65, plain = TLDR)', () => {
  it('the deck: both the plain and the /tldr address already open it — never rewritten', () => {
    expect(a('deck', '/p/hello')).toBeNull();
    expect(a('deck', '/p/hello/tldr')).toBeNull();
    expect(a('deck', '/p/hello/tldr/')).toBeNull();
    expect(a('deck', '/p/hello/listen')).toBe('/p/hello');
    expect(a('deck', '/p/hello', '?read')).toBe('/p/hello'); // came back to the deck from Read
  });

  it('Read after the deck: its own address, keeping other params; the legacy ?read is dropped', () => {
    expect(a('read', '/p/hello')).toBe('/p/hello/read');
    expect(a('read', '/p/hello/tldr')).toBe('/p/hello/read');
    expect(a('read', '/p/hello', '?utm_source=x')).toBe('/p/hello/read?utm_source=x');
    expect(a('read', '/p/hello', '?read')).toBe('/p/hello/read');
    expect(a('read', '/p/hello/read')).toBeNull();
  });

  it('an article whose plain address is Read: plain IS Read', () => {
    expect(a('read', '/p/hello', '', 'read')).toBeNull();
    expect(a('read', '/p/hello/tldr', '', 'read')).toBe('/p/hello');
    expect(a('read', '/p/hello', '?read', 'read')).toBe('/p/hello');
    expect(a('read', '/p/hello/read', '', 'read')).toBeNull(); // opened at /read: kept
  });

  it('Listen has its own address', () => {
    expect(a('listen', '/p/hello')).toBe('/p/hello/listen');
    expect(a('listen', '/p/hello/listen')).toBeNull();
    expect(a('listen', '/p/hello', '?read')).toBe('/p/hello/listen');
  });
});

describe('articleAddress, plain = HTML', () => {
  it('HTML stays on the plain address (or /html when opened there)', () => {
    expect(a('html', '/p/hello', '', 'html')).toBeNull();
    expect(a('html', '/p/hello/html', '', 'html')).toBeNull();
    expect(a('html', '/p/hello/tldr', '', 'html')).toBe('/p/hello'); // the deck closed back to HTML
  });

  it('the deck gets /tldr, Read gets /read', () => {
    expect(a('deck', '/p/hello', '', 'html')).toBe('/p/hello/tldr');
    expect(a('read', '/p/hello', '', 'html')).toBe('/p/hello/read');
  });
});

describe('legacyReadTarget (/p/<slug>?read → /p/<slug>/read)', () => {
  it('redirects the plain address with ?read, keeping other params', () => {
    expect(legacyReadTarget('/p/hello', '?read')).toBe('/p/hello/read');
    expect(legacyReadTarget('/p/hello/', '?read=')).toBe('/p/hello/read');
    expect(legacyReadTarget('/p/hello', '?utm_source=x&read')).toBe('/p/hello/read?utm_source=x');
  });
  it('leaves everything else alone', () => {
    expect(legacyReadTarget('/p/hello', '')).toBeNull();
    expect(legacyReadTarget('/p/hello', '?utm_source=x')).toBeNull();
    expect(legacyReadTarget('/p/hello/tldr', '?read')).toBeNull();
    expect(legacyReadTarget('/archive', '?read')).toBeNull();
  });
});

describe('modeHref', () => {
  it('links the default mode plainly and every other mode by its path', () => {
    expect(modeHref('hello', 'read', 'read')).toBe('/p/hello');
    expect(modeHref('hello', 'read', 'deck')).toBe('/p/hello/read');
    expect(modeHref('hello', 'html', 'html')).toBe('/p/hello');
    expect(modeHref('hello', 'deck', 'html')).toBe('/p/hello/tldr');
  });
});

describe('plainModeOf (the default mode)', () => {
  const all = { read: true, deck: true, listen: true, html: true };
  it('automatic: HTML, else TLDR, else Read', () => {
    expect(plainModeOf('auto', all)).toBe('html');
    expect(plainModeOf('auto', { ...all, html: false })).toBe('deck');
    expect(plainModeOf('auto', { read: true, deck: false, listen: true, html: false })).toBe('read');
  });
  it("the writer's pick when it is published, else automatic", () => {
    expect(plainModeOf('read', all)).toBe('read');
    expect(plainModeOf('tldr', all)).toBe('deck');
    expect(plainModeOf('listen', all)).toBe('listen');
    expect(plainModeOf('listen', { ...all, listen: false })).toBe('html');
    expect(plainModeOf('read', { read: false, deck: true, listen: false, html: true })).toBe('html'); // HTML-only
  });
});
