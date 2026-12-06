import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';

import { Footer } from '@/components/site/Footer';
import { HEAD_TOP_SCRIPT } from '@/components/site/head-script';
import { Masthead } from '@/components/site/Masthead';
import { NavTracker } from '@/components/site/nav-origin';
import { PageTyper } from '@/components/site/PageTyper';
import { ScrollToTop } from '@/components/site/ScrollToTop';
import { yearInZone } from '@/lib/format-date';
import { siteViewModelFrom } from '@/lib/view-models';
import { publishedSubtopics, publishedTopics } from '@/server/public/home';
import { siteDefaultMetadata } from '@/server/public/metadata';
import { getCurrentSite } from '@/server/site/current';

// Public chrome (spec/ui.md §3 "Chrome"): #blog0-root → Masthead → page → Footer, with PageTyper
// typing Home, Archive and About in. Brand values come from the site record. (The boot
// strip was dropped — owner decision, UI review 2026-10-20.)

export const dynamic = 'force-dynamic';

/** Stage A: metadataBase + the site's share card / large card for every public page (SMA-149:
 *  drawn from the wordmark and tagline in Admin → Site). */
export async function generateMetadata(): Promise<Metadata> {
  const site = await getCurrentSite();
  return siteDefaultMetadata({ wordmark: site.wordmark, tagline: site.tagline });
}

export default async function SiteLayout({ children, layer = null }: { children: ReactNode; layer?: ReactNode }) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const site = await getCurrentSite();
  const [topics, subtopics] = await Promise.all([publishedTopics(site.id), publishedSubtopics(site.id)]);
  const vm = siteViewModelFrom(site, { topics, subtopics, year: yearInZone(new Date(), site.timezone) });

  return (
    <div id="blog0-root">
      <Masthead wordmark={vm.wordmark} tagline={vm.tagline} />
      {/* the header's height for an overlay painted before hydration (head-script.ts) */}
      <script nonce={nonce} dangerouslySetInnerHTML={{ __html: HEAD_TOP_SCRIPT }} />
      {/* SMA-147: the page; hidden (kept mounted, scroll saved) while an article layer is open over it */}
      <div id="page-under">{children}</div>
      {/* SMA-147: an article opened from this page, as a layer over it (components/reader/ArticleLayer.tsx) */}
      {layer}
      {/* after the page: see ScrollToTop (SMA-122) */}
      <ScrollToTop />
      <Footer site={vm} />
      <PageTyper />
      <NavTracker />
      {/* smallTech analytics (GA4): public pages only, never /admin. Carries the request nonce —
          under 'strict-dynamic' the CSP ignores 'self' (spec/architecture.md §6). */}
      <script async src="/st-analytics.js" nonce={nonce} />
    </div>
  );
}
