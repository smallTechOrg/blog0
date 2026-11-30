// The address bar of an article page (SMA-65: TLDR is the default mode).
//
//   /p/<slug>          opens the TLDR deck when the article has a published one (Read otherwise)
//   /p/<slug>/tldr     the deck, explicitly (the share link of a deck)
//   /p/<slug>?read     Read, explicitly — what the page shows after the deck is closed / Read is picked
//   /p/<slug>/listen   Listen
//   /p/<slug>/html     HTML (SMA-91), the interactive explainer
//
// `articleAddress` says what the address should become after a mode change, or null to leave it.

export type ArticleMode = 'deck' | 'read' | 'listen' | 'html';

export function articleAddress(o: { base: string; mode: ArticleMode; hasDeck: boolean; pathname: string; search: string }): string | null {
  const path = o.pathname.replace(/\/+$/, '') || '/';
  // keep unrelated query params (utm_…), own the `read` flag
  const params = [...new URLSearchParams(o.search)].filter(([k]) => k !== 'read').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`);

  let want: string;
  if (o.mode === 'deck') {
    // /tldr, and the plain address without ?read, already open the deck
    if (path === o.base + '/tldr' || (path === o.base && !new URLSearchParams(o.search).has('read'))) return null;
    want = o.base;
  } else if (o.mode === 'listen') {
    want = o.base + '/listen';
  } else if (o.mode === 'html') {
    want = o.base + '/html';
  } else {
    want = o.base;
    // without a deck, plain IS Read; with one, Read has to be asked for
    if (o.hasDeck) params.push('read');
  }
  const target = want + (params.length ? '?' + params.join('&') : '');
  const current = path + (o.search && o.search !== '?' ? o.search : '');
  return target === current ? null : target;
}

/** True when the plain article address should open the deck: it has one and Read wasn't asked for. */
export function opensDeckByDefault(hasDeck: boolean, query: Record<string, string | string[] | undefined>): boolean {
  return hasDeck && !('read' in query);
}
