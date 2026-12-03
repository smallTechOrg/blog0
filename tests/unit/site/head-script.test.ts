import { describe, expect, it } from 'vitest';

import { THEME_SCRIPT } from '@/components/site/head-script';

// The pre-paint script (spec/ui.md §1 rule 4): theme, and the typing mark on every load of
// /, /archive and /about (never under reduced motion), with a timeout that hands over anyway.

interface Run {
  attrs: Record<string, string>;
  dataset: Record<string, string>;
  timers: Array<() => void>;
}

function run(opts: { path: string; reduced?: boolean; dark?: boolean; stored?: string; typed?: string }): Run {
  const attrs: Record<string, string> = {};
  const dataset: Record<string, string> = {};
  const timers: Array<() => void> = [];
  const documentElement = {
    dataset,
    setAttribute: (k: string, v: string) => {
      attrs[k] = v;
    },
  };
  const window = {
    location: { pathname: opts.path },
    localStorage: { getItem: (k: string) => (k === 'blog0.theme' ? (opts.stored ?? null) : k === 'blog0.typed' ? (opts.typed ?? null) : null) },
    matchMedia: (q: string) => ({ matches: q.includes('reduced-motion') ? Boolean(opts.reduced) : Boolean(opts.dark) }),
    setTimeout: (fn: () => void) => {
      timers.push(fn);
      return timers.length;
    },
  };
  new Function('window', 'document', THEME_SCRIPT)(window, { documentElement });
  return { attrs, dataset, timers };
}

describe('pre-paint theme + typing script', () => {
  it('every load of /, /archive, /about or an article → data-typing, and a timeout that sets data-typer', () => {
    for (const path of ['/', '/archive', '/about', '/archive/', '/p/humans-are-software', '/p/humans-are-software/']) {
      const r = run({ path });
      expect(r.dataset.typing, path).toBe('1');
      expect(r.attrs, path).not.toHaveProperty('data-typer');
      expect(r.timers, path).toHaveLength(1);
      r.timers[0]();
      expect(r.attrs['data-typer'], path).toBe('');
    }
  });

  it('other pages and reduced motion → no typing', () => {
    expect(run({ path: '/p/humans-are-software/tldr' }).dataset.typing).toBeUndefined();
    expect(run({ path: '/p/humans-are-software/listen' }).dataset.typing).toBeUndefined();
    expect(run({ path: '/privacy' }).dataset.typing).toBeUndefined();
    for (const path of ['/', '/archive', '/about']) {
      const r = run({ path, reduced: true });
      expect(r.dataset.typing, path).toBeUndefined();
      expect(r.timers, path).toHaveLength(0);
    }
  });

  it('SMA-122: a page this visitor has already seen typed renders at once (every mode of an article is one page)', () => {
    const typed = JSON.stringify(['/', '/p/humans-are-software']);
    expect(run({ path: '/', typed }).dataset.typing).toBeUndefined();
    expect(run({ path: '/p/humans-are-software', typed }).dataset.typing).toBeUndefined();
    expect(run({ path: '/p/humans-are-software/read', typed }).dataset.typing).toBeUndefined();
    expect(run({ path: '/archive', typed }).dataset.typing).toBe('1');
    expect(run({ path: '/p/other', typed }).dataset.typing).toBe('1');
    expect(run({ path: '/', typed: 'not json' }).dataset.typing).toBe('1'); // a broken list types as before
  });

  it('still sets the theme: stored choice wins, else the OS preference', () => {
    expect(run({ path: '/x', stored: 'dark' }).attrs['data-theme']).toBe('dark');
    expect(run({ path: '/x', dark: true }).attrs['data-theme']).toBe('dark');
    expect(run({ path: '/x', dark: true, stored: 'light' }).attrs['data-theme']).toBe('light');
    expect(run({ path: '/x' }).attrs['data-theme']).toBe('light');
  });

  it('never throws out of the script', () => {
    expect(() => new Function('window', 'document', THEME_SCRIPT)(undefined, undefined)).not.toThrow();
  });
});

// SMA-68: until the visitor picks a theme with the toggle, the page follows the OS live.
describe('live OS theme (SMA-68)', () => {
  function runLive(opts: { dark: boolean; stored?: string }) {
    const attrs: Record<string, string> = {};
    const store: { value: string | null } = { value: opts.stored ?? null };
    const listeners: Array<(e: { matches: boolean }) => void> = [];
    const window = {
      location: { pathname: '/x' },
      localStorage: { getItem: () => store.value },
      matchMedia: (q: string) => ({
        matches: q.includes('reduced-motion') ? false : opts.dark,
        addEventListener: (_: string, fn: (e: { matches: boolean }) => void) => {
          if (q.includes('color-scheme')) listeners.push(fn);
        },
      }),
      setTimeout: () => 0,
    };
    new Function('window', 'document', THEME_SCRIPT)(window, {
      documentElement: { dataset: {}, setAttribute: (k: string, v: string) => (attrs[k] = v) },
    });
    return { attrs, store, listeners };
  }

  it('follows the OS when it flips, while nothing is stored', () => {
    const r = runLive({ dark: false });
    expect(r.attrs['data-theme']).toBe('light');
    expect(r.listeners).toHaveLength(1);

    r.listeners[0]({ matches: true });
    expect(r.attrs['data-theme']).toBe('dark');
    r.listeners[0]({ matches: false });
    expect(r.attrs['data-theme']).toBe('light');
  });

  it('stops following the OS once the visitor has chosen (the stored choice wins, even if stored later)', () => {
    const r = runLive({ dark: false });
    r.store.value = 'light'; // the toggle stored a choice after load
    r.listeners[0]({ matches: true });
    expect(r.attrs['data-theme']).toBe('light');

    const chosen = runLive({ dark: false, stored: 'dark' });
    chosen.listeners[0]({ matches: false });
    expect(chosen.attrs['data-theme']).toBe('dark');
  });
});
