import { articleCardInput, cardRouteOf, cardVersion } from '@/lib/og/card';
import { renderArticleCard } from '@/server/og/card';
import { cardResponse, shareImageDataUrl } from '@/server/og/serve';
import { loadPublishedArticle } from '@/server/public/articles';
import { sharedArticle } from '@/server/public/metadata';

// GET /og/p/<slug>/<route>?v=<version> (SMA-149): one article address's share card. <route> is
// `article` (the plain /p/<slug>) or read | tldr | listen | html (that mode highlighted). Published
// articles only; anything else is a plain 404.

export const dynamic = 'force-dynamic';

interface Ctx {
  params: Promise<{ slug: string; route: string }>;
}

export async function GET(request: Request, ctx: Ctx): Promise<Response> {
  const { slug, route: segment } = await ctx.params;
  const route = cardRouteOf(segment);
  const page = route ? await loadPublishedArticle(slug) : null;
  if (!route || !page) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'public, max-age=60' } });
  const input = articleCardInput(sharedArticle(page), route, page.site.wordmark, page.shareImage ? { sha256: page.shareImage.sha256 } : null);
  return cardResponse(request, `p/${page.article.slug}/${segment}`, cardVersion(input), async () =>
    renderArticleCard(input, await shareImageDataUrl(page.shareImage)),
  );
}
