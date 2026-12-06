'use client';

import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';

import { holdScroll, jumpTo } from '@/components/design/overlay';
import { recordedPath } from '@/components/site/nav-origin';

/* SMA-147: an article opened from another page of the site is a layer over that page.
 *
 * The site layout renders an `@layer` slot next to the page; Next.js intercepts a client navigation
 * to /p/<slug> (and /read, /tldr, /html, /listen) into it, so the address is the article's real
 * link while the page underneath stays mounted. A direct load or a reload is not intercepted: the
 * full article page renders as before.
 *
 * The layer is not a separate scroll box. While it is open the page underneath is hidden
 * (`html[data-layer]` hides `#page-under`, additions.css) with its scroll position saved, and the
 * article uses the window's scroll like the full page — so the sticky mode bar, paragraph links,
 * the Listen view's follow-along and the deck's page lock work unchanged. Closing (the X, or Back)
 * shows the page underneath again at the same scroll position, with nothing reloaded.
 *
 * Depth: opening another article from inside the layer (Next →) stacks a history entry; the X
 * closes the whole stack, back to the page underneath. Each layer entry keeps its depth in
 * history.state (`b0LayerDepth`), so Back and Forward through the stack know theirs too. */

const DEPTH_KEY = 'b0LayerDepth';

export interface ArticleLayerApi {
  /** Close the layer: back to the page it was opened over. */
  close: () => void;
}

const LayerContext = createContext<ArticleLayerApi | null>(null);

/** The open layer, or null on a full article page. */
export function useArticleLayer(): ArticleLayerApi | null {
  return useContext(LayerContext);
}

/* The depth of the open layer (0: none). */
let openDepth = 0;
/* Set when a link to another article is clicked inside a layer: the depth the next layer stacks on.
   The article being left keeps the page underneath hidden, so it never flashes between the two. */
let stackingFrom = 0;
/* The page underneath's scroll offset, from when the first layer of a stack opened. */
let underScroll = 0;
/* The address of the page underneath: a layer closed back to it (the X, Back) restores its offset;
   a layer left by a link to another page (Archive …) goes to that page, which starts at the top
   (ScrollToTop). */
let underPath = '';

/** The page the layer opened over: the navigation tracker has not recorded the article yet when the
 *  layer mounts (its effect runs after this layout effect), so its current page is that page. */
function underPathOf(): string {
  return recordedPath() ?? '';
}

/** The article an address belongs to (a mode change rewrites the address in place). */
function entryKey(): string {
  const m = /^\/p\/[^/]+/.exec(window.location.pathname);
  return m ? m[0] : window.location.pathname;
}

/** This history entry's stored depth (Back / Forward into a layer entry), or 0. Stored with the
 *  entry's article, so a state copied to another entry never counts. */
function readDepth(): number {
  try {
    const v = (window.history.state as Record<string, unknown> | null)?.[DEPTH_KEY] as { at?: unknown; depth?: unknown } | undefined;
    return v && v.at === entryKey() && typeof v.depth === 'number' && v.depth > 0 ? v.depth : 0;
  } catch {
    return 0;
  }
}

function writeDepth(depth: number): void {
  try {
    window.history.replaceState({ ...(window.history.state ?? {}), [DEPTH_KEY]: { at: entryKey(), depth } }, '', window.location.href);
  } catch {
    /* history unavailable: the X falls back to one step back */
  }
}

/** Puts the page underneath back where it was, once it is shown again. */
function restoreUnder(): void {
  holdScroll();
  const y = underScroll;
  // the header compacts past 56 px (Masthead); compact it first, or its shrinking afterwards
  // shifts the page under the restored offset
  if (y > 56) document.querySelector('.sitehead')?.classList.add('is-compact');
  jumpTo(y);
  // the page lays itself out again as it is shown (sticky stacks measure): put it back once more
  // when it has, so a page still settling is not left short of the offset
  window.requestAnimationFrame(() => {
    if (document.documentElement.hasAttribute('data-layer')) return; // another layer took over
    jumpTo(y);
    window.setTimeout(() => {
      if (!document.documentElement.hasAttribute('data-layer') && Math.abs(window.scrollY - y) > 2) jumpTo(y);
    }, 120);
  });
}

export function ArticleLayer({ children }: { children: ReactNode }) {
  const router = useRouter();
  const depth = useRef(0);

  useLayoutEffect(() => {
    const html = document.documentElement;
    const known = readDepth();
    const from = stackingFrom || openDepth; // opened from inside another layer
    stackingFrom = 0;
    if (!from && !known) {
      underScroll = window.scrollY || document.documentElement.scrollTop || 0;
      underPath = underPathOf();
    }
    depth.current = known || from + 1;
    openDepth = depth.current;
    if (!known) writeDepth(depth.current);
    html.setAttribute('data-layer', '');
    jumpTo(0);

    /* a link to another article, clicked in this layer, opens the next layer of the stack */
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]');
      if (!a) return;
      const url = new URL((a as HTMLAnchorElement).href, window.location.href);
      const m = /^\/p\/[^/]+/.exec(url.pathname);
      if (url.origin === window.location.origin && m && m[0] !== entryKey()) stackingFrom = depth.current;
    };
    document.addEventListener('click', onClick, true);

    return () => {
      document.removeEventListener('click', onClick, true);
      if (openDepth === depth.current) openDepth = 0;
      if (stackingFrom) return; // the next article of the stack is on its way: keep the page hidden
      html.removeAttribute('data-layer');
      if (underPath && window.location.pathname === underPath) restoreUnder(); // closed: back to the page underneath
    };
  }, []);

  const close = useCallback(() => {
    const d = depth.current || readDepth();
    if (d > 1) window.history.go(-d);
    else router.back();
  }, [router]);

  const api = useMemo(() => ({ close }), [close]);
  return (
    <LayerContext.Provider value={api}>
      <div className="artlayer" data-testid="article-layer">
        {children}
      </div>
    </LayerContext.Provider>
  );
}
