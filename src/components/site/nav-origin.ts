'use client';

import { useEffect } from 'react';

import { usePathname } from 'next/navigation';

/* SMA-95: Close / X takes the reader back to where they opened the article from. The site records
   its own client-side navigations here (module state: a full page load starts empty, so a page
   reached from another site or a fresh tab has no in-site origin and falls back to home). Mode
   changes inside one article (/p/<slug>, …/tldr, …/listen, …/html) are one page. */

let current: string | null = null;
let previous: string | null = null;

/** The page an address belongs to: every mode of one article is the same page. */
export function pageKey(path: string): string {
  const m = /^\/p\/[^/]+/.exec(path);
  return m ? m[0] : path;
}

export function recordNavigation(path: string): void {
  if (current !== null && pageKey(current) === pageKey(path)) {
    current = path;
    return;
  }
  previous = current;
  current = path;
}

/** True when the reader got to `path` from another page of this site (so Back returns there). */
export function cameFromSite(path: string): boolean {
  return previous !== null && current !== null && pageKey(current) === pageKey(path) && pageKey(previous) !== pageKey(path);
}

/** The last page recorded. Read before the tracker's effect runs for a new page (an article layer's
 *  layout effect), it is the page the reader came from (SMA-147). */
export function recordedPath(): string | null {
  return current;
}

/** For tests. */
export function resetNavigation(): void {
  current = null;
  previous = null;
}

/** Mounted once in the public layout. */
export function NavTracker(): null {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname) recordNavigation(pathname);
  }, [pathname]);
  return null;
}
