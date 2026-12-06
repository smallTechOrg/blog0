'use client';

import { usePathname } from 'next/navigation';
import { useLayoutEffect } from 'react';

import { ARTICLE_TYPE_ROUTE, markTyped, setTypingRoute, shouldType } from '@/components/design/motion';
import { typePage } from '@/components/design/page-typer';

/** How long a page must have been typing before leaving it counts as having seen it typed. */
const SEEN_AFTER_MS = 1000;

/* Mounted once by the site layout. On every route (document load or client navigation) it
   re-decides the typing mark and, on Home, Archive, About and an article's Read page, types the whole page in — before
   the new page paints, so no text flashes in first. `data-typer` tells additions.css the engine
   has taken over from the pre-paint hide. */
/* Whether the previous route was an article layer (SMA-147). */
let lastWasLayer = false;

export function PageTyper() {
  const pathname = usePathname();
  /* opening the deck rewrites /p/<slug> to /p/<slug>/tldr in place — the same page */
  const route = pathname.replace(/\/tldr$/, '');

  /* the typing decision reads the real path, so a deck opened straight from /p/<slug>/tldr never
     types the article behind it; opening it in place keeps `route`, so the effect does not re-run */
  useLayoutEffect(() => {
    setTypingRoute(pathname);
    /* SMA-49: an article that opens on its TLDR deck (the default) is not typed — the deck shows at once */
    if (document.querySelector('.tdeck')) delete document.documentElement.dataset.typing;
    /* SMA-147: an article opened as a layer shows at once (it is there to be quick), and the page
       underneath, shown again when the layer closes, was already on screen: neither types */
    const inLayer = document.documentElement.hasAttribute('data-layer');
    if (inLayer || lastWasLayer) delete document.documentElement.dataset.typing;
    lastWasLayer = inLayer;
    const root = document.getElementById('blog0-root');
    /* lift the pre-paint hide first so the typewriter measures the real paint, with transitions
       held (a colour mid-transition would read as transparent); all in this frame */
    const html = document.documentElement;
    html.setAttribute('data-typer-measure', '');
    html.setAttribute('data-typer', '');
    const typing = shouldType() && root !== null;
    /* SMA-122: a page types in once per visitor. It counts as seen once the typing completes, or once
       it has run for a second before the reader moved on (not React's instant dev re-run). */
    const startedAt = performance.now();
    const typer = typing && root ? typePage(root, { windowTop: () => document.querySelector('.sitehead')?.getBoundingClientRect().bottom ?? 0, pinned: document.querySelector('.sitehead'), untilFold: ARTICLE_TYPE_ROUTE.test(route), onDone: () => markTyped(route) /* SMA-122: once per visitor */ }) : () => {};
    void document.body.offsetWidth; // apply the hidden ink before transitions come back
    html.removeAttribute('data-typer-measure');
    const seen = () => {
      if (typing && performance.now() - startedAt >= SEEN_AFTER_MS) markTyped(route);
    };
    window.addEventListener('pagehide', seen); // a reload or a closed tab runs no cleanup
    return () => {
      window.removeEventListener('pagehide', seen);
      seen();
      typer();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run per page (`route`), not when the deck opens in place
  }, [route]);

  return null;
}
