'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef } from 'react';

import { jumpTo } from '@/components/design/overlay';

import { pageKey } from './nav-origin';

/* SMA-122: a page opened from another page of the site starts at the very top, with the full
   masthead in view. Next.js keeps the old page's scroll position when the new page is in view, or
   scrolls to the top of the page block (under the masthead) — so an article opened from a
   scrolled home page arrived part-way down, and a deck opened on it later handed Read that offset.

   Mounted after the page in the site layout: its layout effect runs after Next.js's own scroll
   handling and before the page's passive effects (the deck records the offset it restores in one).
   Not on the first load, not on back/forward (the browser and Next.js restore those), not when the
   address carries a #fragment (that is where the reader asked to go), and not on a mode change
   inside one article (/p/<slug>, …/read, …/tldr, …/html are one page). */
export function ScrollToTop(): null {
  const pathname = usePathname();
  const last = useRef<string | null>(null);
  const popped = useRef(false);

  useEffect(() => {
    const onPop = () => {
      popped.current = true;
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useLayoutEffect(() => {
    if (!pathname) return;
    const key = pageKey(pathname);
    const prev = last.current;
    last.current = key;
    const wasPop = popped.current;
    popped.current = false;
    if (prev === null || prev === key || wasPop || window.location.hash) return;
    jumpTo(0);
  }, [pathname]);

  return null;
}
