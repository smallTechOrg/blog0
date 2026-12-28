import 'server-only';

import { and, desc, eq, sql } from 'drizzle-orm';
import type { Metadata, MetadataRoute } from 'next';

import {
  articleCardAlt,
  articleCardInput,
  articleCardPath,
  MODE_LABEL,
  sharedMode,
  siteCardAlt,
  siteCardPath,
  type CardRoute,
  type SiteCardInput,
} from '@/lib/og/card';
import type { ArticleViewModel } from '@/lib/view-models';

import { getConfig } from '../config';
import { getDb } from '../db/client';
import { article, articleFormat, articleRevision, type SiteRow } from '../db/schema';
import { getCurrentSite } from '../site/current';
import { publishedWhere, type PublishedArticlePage } from './articles';
import { FEATURED_MAX } from './home';
import { buildRssFeed, RSS_ITEM_LIMIT } from './rss';
import { articleJsonLd, homeJsonLd, ogImageMetadata, twitterMetadata, type ShareCard } from './seo';

// Page metadata for the reader site (design `titleFor`: "<Title> — blog0", home = "blog0";
// spec/capabilities/article-reading.md: meta description = dek; Open Graph for link previews),
// plus the sitemap and robots data (spec/capabilities/reader-site.md "Sitemap/robots").
// Absolute URLs (canonical, og:url, sitemap) come from BLOG0_PUBLIC_BASE_URL.
// Stage A (spec/ui.md §3 "head and share metadata"): every public page carries a share image and
// the large Twitter card; `metadataBase` resolves the image path; JSON-LD data per page.
// SMA-149: the share image is generated (src/lib/og/card.ts, src/app/og): the site card from the
// wordmark + tagline (Admin → Site) and one card per article; a mode address (/read, /tldr, /listen,
// /html) highlights its mode on the card and in the preview title ("<Title> · TLDR").

/** `metadataBase` = BLOG0_PUBLIC_BASE_URL (null when it is not a valid URL — then Next's default). */
export function metadataBaseUrl(): URL | null {
  try {
    return new URL(getConfig().publicBaseUrl);
  } catch {
    return null;
  }
}

export const TITLE_SEPARATOR = ' — ';

/** The feed address in every public page's head (spec/capabilities/reader-site.md "Feed discovery"). */
export const FEED_PATH = '/feed.xml';

/** `alternates.types` for the RSS discovery link. It is set by each helper below beside the page's
 *  canonical, because Next merges `alternates` shallowly (a page's canonical would drop a layout-only `types`). */
export function feedAlternateTypes(wordmark: string): NonNullable<NonNullable<Metadata['alternates']>['types']> {
  return { 'application/rss+xml': [{ url: FEED_PATH, title: wordmark }] };
}

/** "<name> — <wordmark>" (design BRAND_SUFFIX). */
export function pageTitle(name: string, wordmark: string): string {
  return name + TITLE_SEPARATOR + wordmark;
}

/** The card of one article address (SMA-149). */
export function articleShareCard(a: ArticleViewModel, route: CardRoute, wordmark: string, shareImage: { sha256: string } | null): ShareCard {
  const input = articleCardInput(a, route, wordmark, shareImage ? { sha256: shareImage.sha256 } : null);
  return { path: articleCardPath(a.slug, route, input), alt: articleCardAlt(input) };
}

/** The site card (home, archive, about …): wordmark + tagline. */
export function siteShareCard(site: SiteCardInput): ShareCard {
  const input = { wordmark: site.wordmark, tagline: site.tagline };
  return { path: siteCardPath(input), alt: siteCardAlt(input) };
}

const MODE_PATH: Record<Exclude<CardRoute, 'default'>, string> = { read: '/read', tldr: '/tldr', listen: '/listen', html: '/html' };

export function articleMetadata(
  a: ArticleViewModel,
  opts: { wordmark: string; route: CardRoute; publishedAt: Date; updatedAt?: Date | null; shareImage?: { sha256: string } | null },
): Metadata {
  // A mode address that opens a published mode shares as that mode: og:url is the mode address and
  // the preview title names it. The plain address (and a mode that isn't published) shares the article.
  const shared = sharedMode(a, opts.route);
  const url = shared && opts.route !== 'default' ? a.articleUrl + MODE_PATH[opts.route] : a.articleUrl;
  const shareTitle = shared ? `${a.title} · ${MODE_LABEL[shared]}` : a.title;
  const description = a.dek || undefined;
  const card = articleShareCard(a, opts.route, opts.wordmark, opts.shareImage ?? null);
  return {
    title: pageTitle(a.title, opts.wordmark),
    description,
    // Every address shows the same article; search engines index the plain address.
    alternates: { canonical: a.articleUrl, types: feedAlternateTypes(opts.wordmark) },
    authors: [{ name: a.bylineName }],
    openGraph: {
      type: 'article',
      title: shareTitle,
      description,
      url,
      siteName: opts.wordmark,
      publishedTime: opts.publishedAt.toISOString(),
      ...(opts.updatedAt ? { modifiedTime: opts.updatedAt.toISOString() } : {}),
      authors: [a.bylineName],
      section: a.topic || undefined,
      images: ogImageMetadata(card),
    },
    twitter: twitterMetadata({ title: shareTitle, description, card }),
  };
}

/** Metadata for a non-article site page (home, archive, about, not-found). */
export function sitePageMetadata(opts: { title: string; description?: string; url?: string; siteName: string; tagline: string }): Metadata {
  const card = siteShareCard({ wordmark: opts.siteName, tagline: opts.tagline });
  return {
    title: opts.title,
    description: opts.description,
    alternates: { ...(opts.url ? { canonical: opts.url } : {}), types: feedAlternateTypes(opts.siteName) },
    openGraph: {
      type: 'website',
      title: opts.title,
      description: opts.description,
      url: opts.url,
      siteName: opts.siteName,
      images: ogImageMetadata(card),
    },
    twitter: twitterMetadata({ title: opts.title, description: opts.description, card }),
  };
}

/** The (site) layout's defaults, inherited by public pages that set no share tags of their own
 *  (the newsletter link pages): metadataBase, the tagline as description, the site card and the large card. */
export function siteDefaultMetadata(site: SiteCardInput): Metadata {
  const base = metadataBaseUrl();
  const card = siteShareCard(site);
  const description = site.tagline.trim() || undefined;
  return {
    ...(base ? { metadataBase: base } : {}),
    ...(description ? { description } : {}),
    alternates: { types: feedAlternateTypes(site.wordmark) },
    openGraph: { siteName: site.wordmark, ...(description ? { description } : {}), images: ogImageMetadata(card) },
    twitter: twitterMetadata({ title: site.wordmark, description, card }),
  };
}

function sameAsOf(site: Pick<SiteRow, 'socialXUrl' | 'socialLinkedinUrl'>): string[] {
  return [site.socialXUrl, site.socialLinkedinUrl].filter((u): u is string => typeof u === 'string' && u.trim() !== '');
}

/** Home JSON-LD: Organization + WebSite. */
export function homeStructuredData(site: Pick<SiteRow, 'wordmark' | 'socialXUrl' | 'socialLinkedinUrl'>): Record<string, unknown> {
  return homeJsonLd({ brand: site.wordmark, baseUrl: getConfig().publicBaseUrl, sameAs: sameAsOf(site) });
}

/** Article JSON-LD for a loaded published page. */
export function articleStructuredData(page: PublishedArticlePage): Record<string, unknown> {
  return articleJsonLd({
    brand: page.site.wordmark,
    baseUrl: getConfig().publicBaseUrl,
    sameAs: [],
    slug: page.article.slug,
    title: page.article.title,
    dek: page.article.dek || fallbackDescription(page),
    authorName: page.article.bylineName,
    imagePath: articleShareCard(sharedArticle(page), 'default', page.site.wordmark, page.shareImage).path,
    firstPublishedAt: page.publishedAt,
    contentUpdatedAt: page.contentUpdatedAt,
    // an HTML-only article: its text version is the body search engines get
    ...(page.article.blocks.length === 0 && page.htmlText && page.htmlText.words > 0
      ? { articleBody: page.htmlText.markdown, wordCount: page.htmlText.words }
      : {}),
  });
}

/** `generateMetadata` for a non-article site page at `path` ('/', '/archive', '/about'): title and
 *  description from the site record, canonical = the absolute address (BLOG0_PUBLIC_BASE_URL). */
export async function sitePageRouteMetadata(
  path: string,
  page: (site: SiteRow) => { title: string; description?: string },
): Promise<Metadata> {
  const site = await getCurrentSite();
  return sitePageMetadata({ ...page(site), url: getConfig().publicBaseUrl + path, siteName: site.wordmark, tagline: site.tagline });
}

/** The description when the writer gave no dek: the HTML explainer's lead, at most ~160 characters. */
function fallbackDescription(page: PublishedArticlePage): string {
  const lead = page.htmlText?.lead ?? '';
  if (lead.length <= 160) return lead;
  const cut = lead.slice(0, 159);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), 80)).replace(/[\s,;:.!?…—–-]+$/u, '') + '…';
}

/** `generateMetadata` for `/p/<slug>` and its mode addresses; empty for an unknown slug (the page 404s). */
/** The article as the page metadata and its card see it: the dek, or the HTML lead when there is none. */
export function sharedArticle(page: PublishedArticlePage): ArticleViewModel {
  return page.article.dek ? page.article : { ...page.article, dek: fallbackDescription(page) };
}

export function articleRouteMetadata(page: PublishedArticlePage | null, route: CardRoute): Metadata {
  if (!page) return {};
  return articleMetadata(sharedArticle(page), {
    wordmark: page.site.wordmark,
    route,
    publishedAt: page.publishedAt,
    updatedAt: page.updatedAt,
    shareImage: page.shareImage,
  });
}

/** `/sitemap.xml`: the home, archive and about pages plus every published article (Read address). */
export async function sitemapEntries(): Promise<MetadataRoute.Sitemap> {
  const base = getConfig().publicBaseUrl;
  const site = await getCurrentSite();
  const rows = await getDb()
    .select({
      slug: article.slug,
      firstPublishedAt: article.firstPublishedAt,
      lastPublishedAt: article.lastPublishedAt,
      contentUpdatedAt: article.contentUpdatedAt,
    })
    .from(article)
    .where(publishedWhere(site.id))
    .orderBy(desc(article.firstPublishedAt), article.slug);

  const articles: MetadataRoute.Sitemap = rows.map((r) => ({
    url: base + '/p/' + r.slug,
    lastModified: (r.contentUpdatedAt ?? r.lastPublishedAt ?? r.firstPublishedAt) as Date,
    changeFrequency: 'monthly',
    priority: 0.8,
  }));
  const newest = rows.reduce<Date | undefined>((acc, r) => {
    const d = (r.lastPublishedAt ?? r.firstPublishedAt) as Date;
    return !acc || d > acc ? d : acc;
  }, undefined);
  return [
    { url: base + '/', ...(newest ? { lastModified: newest } : {}), changeFrequency: 'weekly', priority: 1 },
    { url: base + '/archive', ...(newest ? { lastModified: newest } : {}), changeFrequency: 'weekly', priority: 0.6 },
    { url: base + '/about', changeFrequency: 'yearly', priority: 0.4 },
    { url: base + '/privacy', changeFrequency: 'yearly', priority: 0.3 },
    ...articles,
  ];
}

/** `/feed.xml`: RSS 2.0 of the newest RSS_ITEM_LIMIT published articles (published revision's
 *  title + dek, canonical Read address), current site only. */
export async function rssFeed(): Promise<string> {
  const base = getConfig().publicBaseUrl;
  const site = await getCurrentSite();
  const rows = await getDb()
    .select({
      slug: article.slug,
      topic: article.topic,
      subtopic: article.subtopic,
      aiGenerated: article.aiGenerated,
      bylineName: article.bylineName,
      firstPublishedAt: article.firstPublishedAt,
      lastPublishedAt: article.lastPublishedAt,
      contentUpdatedAt: article.contentUpdatedAt,
      isFeatured: article.isFeatured,
      featuredRank: article.featuredRank,
      title: articleRevision.title,
      dek: articleRevision.dek,
      // SMA-91: an HTML explainer's lead (only that field of the payload), for items without a dek
      htmlLead: sql<string | null>`${articleFormat.publishedPayload} -> 'text' ->> 'lead'`,
    })
    .from(article)
    .innerJoin(articleRevision, eq(articleRevision.id, article.publishedRevisionId))
    .leftJoin(articleFormat, and(eq(articleFormat.articleId, article.id), eq(articleFormat.kind, 'html')))
    .where(publishedWhere(site.id))
    .orderBy(desc(article.firstPublishedAt), article.slug)
    .limit(RSS_ITEM_LIMIT);

  // The same picks as the home page's Featured stack: flagged, by rank then newest, at most FEATURED_MAX.
  const featured = new Set(
    rows
      .filter((r) => r.isFeatured)
      .sort((a, b) => {
        // rows are newest first already and sort is stable, so equal ranks stay newest first
        const ra = a.featuredRank ?? Number.POSITIVE_INFINITY;
        const rb = b.featuredRank ?? Number.POSITIVE_INFINITY;
        return ra === rb ? 0 : ra - rb;
      })
      .slice(0, FEATURED_MAX)
      .map((r) => r.slug),
  );

  return buildRssFeed(
    { title: site.wordmark, baseUrl: base, description: site.tagline },
    rows.map((r) => {
      const updated = [r.lastPublishedAt, r.contentUpdatedAt].filter((d): d is Date => d instanceof Date);
      return {
        slug: r.slug,
        title: r.title,
        dek: r.dek || r.htmlLead || '',
        topic: r.topic,
        subtopic: r.subtopic,
        aiGenerated: r.aiGenerated,
        bylineName: r.bylineName,
        articleUrl: base + '/p/' + r.slug,
        firstPublishedAt: r.firstPublishedAt as Date,
        updatedAt: updated.length ? new Date(Math.max(...updated.map((d) => d.getTime()))) : null,
        featured: featured.has(r.slug),
      };
    }),
  );
}

/** `/robots.txt`: everything public is crawlable; the desk and the API are not. */
export function robotsRules(): MetadataRoute.Robots {
  const base = getConfig().publicBaseUrl;
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/admin', '/api/'] }],
    sitemap: base + '/sitemap.xml',
    host: base,
  };
}
