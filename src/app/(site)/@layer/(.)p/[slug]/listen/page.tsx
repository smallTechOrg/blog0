import { ArticleLayer } from '@/components/reader/ArticleLayer';

import { articleRoute } from '@/app/(site)/p/[slug]/_lib/article-route';

// SMA-147: /p/<slug>/listen opened from another page of the site — the article as a layer
// over that page (components/reader/ArticleLayer.tsx). A direct load renders the full page instead.

export const dynamic = 'force-dynamic';

const route = articleRoute('listen');
export const generateMetadata = route.generateMetadata;

export default async function LayerPage(props: { params: Promise<{ slug: string }> }) {
  // keyed by article: another article opened from inside the layer is a new layer entry (its depth)
  const { slug } = await props.params;
  return <ArticleLayer key={slug}>{await route.Page(props)}</ArticleLayer>;
}
