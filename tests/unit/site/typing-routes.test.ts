import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { hasTyped, isTypeRoute, markTyped, setTypingRoute, shouldType, typedPageKey, typingActive } from '@/components/design/motion';
import { INK_MS, INK_WEIGHT, SCROLL_SPEEDUP, TYPE_CHAR_MS, cursorAt, firstVisible, paints, weight } from '@/components/design/page-typer';

// Owner decisions (UI review 2026-10-20, spec/ui.md §1 rule 4): Home, /archive and /about type the
// whole page in on every arrival, in reading order, at one constant speed.

describe('page typewriter', () => {
  it('types every character at the same constant speed', () => {
    expect(TYPE_CHAR_MS).toBe(10);
  });

  it('whitespace costs no time', () => {
    expect(weight(' a b\n c ')).toBe(3);
    expect(weight('   ')).toBe(0);
  });

  it('finds where the untyped tail starts, strictly in order across texts', () => {
    const texts = ['blog0', 'a tagline', ' ', 'Archive'];
    expect(cursorAt(texts, 0)).toEqual({ index: 0, offset: 0 });
    expect(cursorAt(texts, 4)).toEqual({ index: 0, offset: 4 });
    expect(cursorAt(texts, 5)).toEqual({ index: 1, offset: 0 });
    expect(cursorAt(texts, 6)).toEqual({ index: 1, offset: 2 }); // skips the space
    expect(cursorAt(texts, 13)).toEqual({ index: 3, offset: 0 }); // skips the blank text
    expect(cursorAt(texts, 19)).toEqual({ index: 3, offset: 6 });
    expect(cursorAt(texts, 20)).toBeNull();
    expect(cursorAt([], 0)).toBeNull();
  });
});

describe('ink (lines, boxes, images, icons)', () => {
  it('costs a few characters of time and draws in a little longer than that', () => {
    expect(INK_WEIGHT).toEqual({ line: 3, scan: 6 });
    expect(INK_MS).toEqual({ line: 180, scan: 320 });
  });

  it('only a colour that paints counts', () => {
    expect(paints('rgb(0, 0, 0)')).toBe(true);
    expect(paints('rgba(10, 20, 30, 0.4)')).toBe(true);
    expect(paints('rgba(0, 0, 0, 0)')).toBe(false);
    expect(paints('transparent')).toBe(false);
    expect(paints('color(srgb 0 0 0 / 0)')).toBe(false);
    expect(paints('')).toBe(false);
  });
});

describe('scrolling down', () => {
  it('speeds typing up while the typing point is still in the window', () => {
    expect(SCROLL_SPEEDUP).toBe(4);
  });

  it('skips ahead to the first text that reaches into the window', () => {
    const bottoms = [10, 40, 90, 130, 300];
    const at = (i: number) => bottoms[i];
    expect(firstVisible(at, 0, 5, 60)).toBe(2); // texts 0–1 ended above the window
    expect(firstVisible(at, 3, 5, 60)).toBe(3); // already visible: no skip
    expect(firstVisible(at, 0, 5, 0)).toBe(0);
    expect(firstVisible(at, 0, 5, 500)).toBe(5); // all above: everything lands
  });
});

describe('isTypeRoute', () => {
  it('names /, /archive, /about and an article Read page (trailing slash ignored) and nothing else', () => {
    expect(isTypeRoute('/')).toBe(true);
    expect(isTypeRoute('')).toBe(true);
    expect(isTypeRoute('/archive')).toBe(true);
    expect(isTypeRoute('/about')).toBe(true);
    expect(isTypeRoute('/archive/')).toBe(true);
    expect(isTypeRoute('/p/humans-are-software')).toBe(true);
    expect(isTypeRoute('/p/humans-are-software/listen')).toBe(false);
    expect(isTypeRoute('/p/humans-are-software/tldr')).toBe(false);
    expect(isTypeRoute('/p/humans-are-software/read')).toBe(true);
    expect(isTypeRoute('/p/humans-are-software/html')).toBe(false);
    expect(isTypeRoute('/archive/extra')).toBe(false);
    expect(isTypeRoute('/privacy')).toBe(false);
  });
});

describe('setTypingRoute (client route change)', () => {
  const g = globalThis as { document?: unknown };
  let dataset: Record<string, string>;

  beforeEach(() => {
    dataset = {};
    g.document = { documentElement: { dataset } };
  });
  afterEach(() => {
    delete g.document;
  });

  it('marks a typing route and clears the mark elsewhere', () => {
    setTypingRoute('/archive');
    expect(dataset.typing).toBe('1');
    expect(typingActive()).toBe(true);
    expect(shouldType()).toBe(true);
    setTypingRoute('/privacy');
    expect(dataset).not.toHaveProperty('typing');
    expect(shouldType()).toBe(false);
    setTypingRoute('/');
    expect(dataset.typing).toBe('1');
  });

  it('SMA-122: a page the visitor has seen typed is not typed again (any mode of an article)', () => {
    const store: Record<string, string> = {};
    const w = globalThis as { window?: unknown };
    w.window = { localStorage: { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } } };
    try {
      expect(typedPageKey('/p/hello/read')).toBe('/p/hello');
      expect(hasTyped('/archive')).toBe(false);
      markTyped('/archive');
      markTyped('/p/hello/read');
      expect(hasTyped('/archive')).toBe(true);
      expect(hasTyped('/p/hello')).toBe(true);
      setTypingRoute('/archive');
      expect(dataset).not.toHaveProperty('typing');
      setTypingRoute('/about');
      expect(dataset.typing).toBe('1');
    } finally {
      delete w.window;
    }
  });

  it('is a no-op without a document', () => {
    delete g.document;
    expect(() => setTypingRoute('/archive')).not.toThrow();
    expect(typingActive()).toBe(false);
  });
});
