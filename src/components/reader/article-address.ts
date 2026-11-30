// The address bar of an article page (SMA-65; default mode per article, src/lib/opens-in.ts).
//
//   /p/<slug>          the article's default mode (`plain`): HTML when there is one, else the TLDR
//                      deck, else Read — or what the writer picked
//   /p/<slug>/read     Read
//   /p/<slug>/tldr     the deck (the share link of a deck)
//   /p/<slug>/listen   Listen
//   /p/<slug>/html     HTML (SMA-91), the interactive explainer
//
// The legacy /p/<slug>?read redirects to /p/<slug>/read (src/proxy.ts). The default mode stays on
// the plain address; every other mode shows its own. `articleAddress` says what the address should
// become after a mode change, or null to leave it.

import type { PlainMode } from '@/lib/opens-in';

export type ArticleMode = PlainMode;

const SUFFIX: Record<ArticleMode, string> = { read: '/read', deck: '/tldr', listen: '/listen', html: '/html' };

export function articleAddress(o: { base: string; mode: ArticleMode; plain: ArticleMode; pathname: string; search: string }): string | null {
  const path = o.pathname.replace(/\/+$/, '') || '/';
  const query = new URLSearchParams(o.search);
  // keep unrelated query params (utm_…); drop the legacy `read` flag
  const params = [...query].filter(([k]) => k !== 'read').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`);

  // a mode's own address already opens it — never rewritten
  if (path === o.base + SUFFIX[o.mode]) return null;
  let want: string;
  if (o.mode === o.plain) {
    if (path === o.base && !query.has('read')) return null; // the plain address opens it
    want = o.base;
  } else {
    want = o.base + SUFFIX[o.mode];
  }
  const target = want + (params.length ? '?' + params.join('&') : '');
  const current = path + (o.search && o.search !== '?' ? o.search : '');
  return target === current ? null : target;
}

/** The link to an article in a given mode (cards, the archive): the default mode is the plain address. */
export function modeHref(slug: string, mode: ArticleMode, plain: ArticleMode): string {
  const base = '/p/' + slug;
  return mode === plain ? base : base + SUFFIX[mode];
}

/** The /read address for a legacy /p/<slug>?read URL (other params kept), or null when it isn't one. */
export function legacyReadTarget(pathname: string, search: string): string | null {
  const m = /^(\/p\/[^/]+)\/?$/.exec(pathname);
  const query = new URLSearchParams(search);
  if (!m || !query.has('read')) return null;
  query.delete('read');
  const rest = query.toString();
  return m[1] + '/read' + (rest ? '?' + rest : '');
}
