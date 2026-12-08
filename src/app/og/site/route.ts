import { cardVersion } from '@/lib/og/card';
import { renderSiteCard } from '@/server/og/card';
import { cardResponse } from '@/server/og/serve';
import { getCurrentSite } from '@/server/site/current';

// GET /og/site?v=<version> (SMA-149): the site's share card — the wordmark and tagline from
// Admin → Site — for the home, archive, about and other non-article pages.

export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  const site = await getCurrentSite();
  const input = { wordmark: site.wordmark, tagline: site.tagline };
  return cardResponse(request, 'site', cardVersion(input), () => renderSiteCard(input));
}
