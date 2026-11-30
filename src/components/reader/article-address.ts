// The address bar of an article page (SMA-65; default mode per article, src/lib/opens-in.ts).
//
//   /p/<slug>          the article's default mode (`plain`): HTML when there is one, else the TLDR
//                      deck, else Read — or what the writer picked
//   /p/<slug>/tldr     the deck, explicitly (the share link of a deck)
//   /p/<slug>?read     Read, explicitly — when the plain address opens something else
//   /p/<slug>/listen   Listen
//   /p/<slug>/html     HTML (SMA-91), the interactive explainer
//
// `articleAddress` says what the address should become after a mode change, or null to leave it.

import type { PlainMode } from '@/lib/opens-in';

export type ArticleMode = PlainMode;

const SUFFIX: Record<Exclude<ArticleMode, 'read'>, string> = { deck: '/tldr', listen: '/listen', html: '/html' };

export function articleAddress(o: { base: string; mode: ArticleMode; plain: ArticleMode; pathname: string; search: string }): string | null {
  const path = o.pathname.replace(/\/+$/, '') || '/';
  const query = new URLSearchParams(o.search);
  // keep unrelated query params (utm_…), own the `read` flag
  const params = [...query].filter(([k]) => k !== 'read').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`);

  // a mode's own address already opens it — never rewritten
  if (o.mode !== 'read' && path === o.base + SUFFIX[o.mode]) return null;
  let want: string;
  if (o.mode === o.plain) {
    // the plain address opens it (without ?read)
    if (path === o.base && !query.has('read')) return null;
    want = o.base;
  } else if (o.mode === 'read') {
    want = o.base;
    params.push('read'); // the plain address opens another mode: Read has to be asked for
  } else {
    want = o.base + SUFFIX[o.mode];
  }
  const target = want + (params.length ? '?' + params.join('&') : '');
  const current = path + (o.search && o.search !== '?' ? o.search : '');
  return target === current ? null : target;
}

/** What the plain article address opens on load: its default mode, unless Read was asked for (?read). */
export function plainOpens(plain: ArticleMode, query: Record<string, string | string[] | undefined>): ArticleMode {
  return 'read' in query ? 'read' : plain;
}

/** The link to an article in a given mode (cards, the archive). */
export function modeHref(slug: string, mode: ArticleMode, plain: ArticleMode): string {
  const base = '/p/' + slug;
  if (mode === plain) return base;
  return mode === 'read' ? base + '?read' : base + SUFFIX[mode];
}
