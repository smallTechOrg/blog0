'use client';

import { useEffect, useLayoutEffect, useState } from 'react';

// Shared behaviour of the full-viewport overlays (the TLDR deck and the card's Listen sheet).

/** Where the site header ends (px), so an overlay starts under it and the header stays in view.
 *  Measured rather than assumed: the header is taller before it compacts. */
export function useHeadTop(): number {
  const [headTop, setHeadTop] = useState(0);
  useLayoutEffect(() => {
    function measure() {
      const el = document.querySelector('.sitehead');
      setHeadTop(el ? Math.max(0, Math.round(el.getBoundingClientRect().bottom)) : 0);
    }
    measure();
    // The header can still be settling when an overlay opens on page load (web fonts, the masthead
    // typing in): follow its size, not just window resizes, or its first, short measurement leaves
    // the site header covering the overlay's own top strip.
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, { passive: true });
    const head = document.querySelector('.sitehead');
    const ro = typeof ResizeObserver === 'function' && head ? new ResizeObserver(measure) : null;
    if (ro && head) ro.observe(head);
    let alive = true;
    void document.fonts?.ready.then(() => {
      if (alive) measure();
    });
    return () => {
      alive = false;
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure);
      ro?.disconnect();
    };
  }, []);
  return headTop;
}

/* SMA-147: an article layer closing puts the page underneath back at its own offset; an overlay
   unmounting with it (the deck) must not then move the page to where the article was. */
let holdUntil = 0;
export function holdScroll(ms = 600): void {
  holdUntil = performance.now() + ms;
}

function scrollOffset(): number {
  return window.pageYOffset || document.documentElement.scrollTop || 0;
}

/**
 * Locks the page underneath while the overlay is open (`overscroll` also stops the rubber-band).
 * Locking can clamp the page's scroll, so the offset is recorded on open and put back on close —
 * the reader lands exactly where they left off.
 */
export function usePageLock({ overscroll = false, toTop = false }: { overscroll?: boolean; toTop?: boolean } = {}): void {
  useEffect(() => {
    // SMA-122: an overlay the page opened on (the deck on arrival) has no "where they left off":
    // the reader hasn't seen the page yet, so closing it shows the page from the top.
    const at = toTop ? 0 : scrollOffset();
    const root = document.documentElement;
    const prevOverflow = document.body.style.overflow;
    const prevOverscroll = root.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    if (overscroll) root.style.overscrollBehavior = 'none';
    return () => {
      document.body.style.overflow = prevOverflow;
      if (overscroll) root.style.overscrollBehavior = prevOverscroll;
      window.requestAnimationFrame(() => {
        if (performance.now() < holdUntil) return; // a closing article layer owns the scroll
        if (Math.abs(scrollOffset() - at) <= 2) return;
        jumpTo(at); // 'auto' follows the page's smooth scrolling: the restore must not sweep
      });
    };
  }, [overscroll, toTop]);
}

/** Scrolls the window at once — never animated, whatever the page's `scroll-behavior` (the site's
 *  smooth scrolling would otherwise sweep the whole page past on a page change). */
export function jumpTo(top: number): void {
  try {
    window.scrollTo({ top, left: 0, behavior: 'instant' });
  } catch {
    window.scrollTo(0, top);
  }
}
