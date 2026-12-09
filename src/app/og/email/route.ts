import { emailMastheadVersion } from '@/lib/og/card';
import { renderEmailMasthead } from '@/server/og/card';
import { cardResponse } from '@/server/og/serve';
import { getCurrentSite } from '@/server/site/current';

// GET /og/email?v=<version> (SMA-153): the masthead image at the top of every email blog0 sends —
// the logo mark and the wordmark from Admin → Site, in amber on a transparent ground.

export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  const site = await getCurrentSite();
  const input = { wordmark: site.wordmark };
  return cardResponse(request, 'email-masthead', emailMastheadVersion(input), () => renderEmailMasthead(input));
}
