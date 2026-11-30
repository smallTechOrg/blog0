// SMA-95: Close / X goes back to where the reader opened the article from.
import { beforeEach, describe, expect, it } from 'vitest';

import { cameFromSite, pageKey, recordNavigation, resetNavigation } from '@/components/site/nav-origin';

beforeEach(() => resetNavigation());

describe('nav-origin', () => {
  it('treats every mode of one article as one page', () => {
    expect(pageKey('/p/abc')).toBe('/p/abc');
    expect(pageKey('/p/abc/html')).toBe('/p/abc');
    expect(pageKey('/archive')).toBe('/archive');
  });

  it('an article opened from another page of the site came from the site', () => {
    recordNavigation('/archive');
    recordNavigation('/p/abc/html');
    expect(cameFromSite('/p/abc/html')).toBe(true);
    // switching modes inside the article keeps the origin
    recordNavigation('/p/abc');
    expect(cameFromSite('/p/abc')).toBe(true);
  });

  it('an article that is the first page loaded (a shared link, a new tab) did not', () => {
    recordNavigation('/p/abc');
    expect(cameFromSite('/p/abc')).toBe(false);
    recordNavigation('/p/abc/tldr');
    expect(cameFromSite('/p/abc/tldr')).toBe(false);
  });

  it('article to article: the origin is the previous article', () => {
    recordNavigation('/');
    recordNavigation('/p/one');
    recordNavigation('/p/two');
    expect(cameFromSite('/p/two')).toBe(true);
  });
});
