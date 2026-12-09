import 'server-only';

import { and, desc, eq, isNotNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { buildDeckSlides, tldrMinutes } from '@/lib/deck/timing';
import { fmtDate } from '@/lib/format-date';
import { plainModeOf } from '@/lib/opens-in';
import type { RenderedArticle } from '@/lib/content/types';
import { resolveMarks, toTimedParagraphs } from '@/lib/listen/estimate';
import { listenMinutes } from '@/lib/listen/marks';
import {
  type ArticleViewModel,
  type ListenViewModel,
  type PostCardViewModel,
} from '@/lib/view-models';

import { isValidSlug } from '../articles/slug';
import { getConfig } from '../config';
import { getRenderedRevision } from '../content';
import { countWords, WORDS_PER_MINUTE } from '../content/stats';
import { htmlTextOf, type HtmlText } from '../b0html/text';
import { getDb } from '../db/client';
import { appUser, article, articleFormat, articleRevision, mediaAsset } from '../db/schema';
import { readHtmlPayload, readListenPayload, readTldrPayload, type ListenPayload, type TldrPayload } from '../formats/payload';
import { log } from '../log';
import { getCurrentSite } from '../site/current';
import { loadImageDims, mediaImageSrcs } from './image-dims';

// Published-only reads for the reader site (spec/architecture.md §3 "Public article"). Every
// query filters by the current site AND `status = 'published'` AND a non-null published revision
// (publishedWhere), so drafts, submitted/approved pieces and unpublished articles (status back to
// 'draft', pointers kept) are invisible. Readers get the PUBLISHED revision and the PUBLISHED
// TLDR / Listen payloads only — never the current revision, the draft deck or the draft recording.
// No AI call happens here.

/** The published-only filter, shared by every public query (pages, proxy, metadata, sitemap). */
export function publishedWhere(siteId: string) {
  return and(
    eq(article.siteId, siteId),
    eq(article.status, 'published'),
    isNotNull(article.publishedRevisionId),
    isNotNull(article.firstPublishedAt),
  );
}

/** The `listen` format row joined beside the `tldr` one (two rows of the same table). */
const listenFormat = alias(articleFormat, 'listen_format');
/** SMA-91: the `html` format row, a third join of the same table. */
const htmlFormat = alias(articleFormat, 'html_format');

/** Join conditions: the published revision, the tldr format row, the listen format row. */
const onPublishedRevision = eq(articleRevision.id, article.publishedRevisionId);
const onTldr = and(eq(articleFormat.articleId, article.id), eq(articleFormat.kind, 'tldr'));
const onListen = and(eq(listenFormat.articleId, article.id), eq(listenFormat.kind, 'listen'));
const onHtml = and(eq(htmlFormat.articleId, article.id), eq(htmlFormat.kind, 'html'));

/** A stored published payload, validated; null (with a warning log) when malformed — readers then simply don't get that format. */
function published<T>(read: (raw: unknown) => T | null, raw: unknown, event: string, articleId: string): T | null {
  const payload = read(raw);
  if (payload === null && raw != null) {
    log.warn(event, { msg: 'Published payload failed validation — format not offered to readers', article_id: articleId });
  }
  return payload;
}

/** A published slide as the reader gets it: the text and, for an image slide, its same-origin URL. */
export function publicSlide(s: TldrPayload['slides'][number]): { text: string; image?: { url: string; alt: string }; live?: { html: string; label: string } } {
  if (s.live) return { text: s.text, live: { html: s.live.html, label: s.live.label } };
  return s.image ? { text: s.text, image: { url: `/media/${s.image.key}`, alt: s.image.alt } } : { text: s.text };
}

/** Minutes for the capsule/card TLDR badge: the design's formula over the whole deck (intro included). */
export function deckMinutes(title: string, dek: string, deck: TldrPayload | null): number | null {
  return deck ? tldrMinutes(buildDeckSlides(title, dek, deck.slides.map(publicSlide))) : null;
}

function absolute(path: string): string {
  return getConfig().publicBaseUrl + path;
}

export function articlePath(slug: string): string {
  return '/p/' + slug;
}

/**
 * The reader's Listen view model from a published payload (reader-facing fields only). Marks are
 * resolved per request over the CURRENTLY PUBLISHED revision's paragraphs and the published
 * recording's duration (spec/capabilities/listen-sync.md → resolveMarks): stored marks covering
 * the text are served as 'synced', otherwise estimated from word counts.
 */
function listenViewModel(payload: ListenPayload, paragraphs: RenderedArticle['paragraphs'], slug: string): ListenViewModel {
  const { marks, timing } = resolveMarks(payload.marks, toTimedParagraphs(paragraphs), payload.audio.durationMs);
  return {
    audioUrl: '/media/' + payload.audio.key,
    mimeType: payload.audio.mimeType,
    durationMs: payload.audio.durationMs,
    marks,
    timing,
    shareUrl: absolute(articlePath(slug) + '/listen'),
  };
}

export interface NextCandidate {
  slug: string;
  title: string;
  firstPublishedAt: Date;
}

/**
 * "Next: <title> →" (divergence 24): the next newer published article by first-published
 * date, wrapping to the oldest. Null when the article is the only one (or not in the list).
 */
export function nextArticleOf(list: readonly NextCandidate[], slug: string): { slug: string; title: string } | null {
  const sorted = [...list].sort(
    (a, b) => a.firstPublishedAt.getTime() - b.firstPublishedAt.getTime() || a.slug.localeCompare(b.slug),
  );
  const i = sorted.findIndex((c) => c.slug === slug);
  if (i === -1 || sorted.length < 2) return null;
  const n = sorted[(i + 1) % sorted.length];
  return { slug: n.slug, title: n.title };
}

export interface PublishedArticlePage {
  article: ArticleViewModel;
  /** The article's id — only ever used server-side, to build the Edit link for a signed-in viewer (SMA-51). */
  articleId: string;
  /** Instants for OG tags (`article:published_time`, `article:modified_time`). */
  publishedAt: Date;
  /** When the article last changed for readers: the body-change date when known, else the last publish. */
  updatedAt: Date | null;
  /** `article.content_updated_at` (JSON-LD dateModified falls back to the first publish). */
  contentUpdatedAt: Date | null;
  site: { wordmark: string; timezone: string };
  /** SMA-91: the HTML explainer's text version (server-side only: search metadata, JSON-LD). */
  htmlText: HtmlText | null;
  /** SMA-149: the writer's share image, drawn inside the link-preview card (server-side only). */
  shareImage: { storageKey: string; mimeType: string; sha256: string } | null;
}

/** The reader page's data for `/p/<slug>` — null for unknown, malformed or unpublished slugs. */
export async function loadPublishedArticle(slug: string): Promise<PublishedArticlePage | null> {
  if (!isValidSlug(slug)) return null;
  const site = await getCurrentSite();

  const [row] = await getDb()
    .select({
      id: article.id,
      slug: article.slug,
      topic: article.topic,
      subtopic: article.subtopic,
      aiGenerated: article.aiGenerated,
      opensIn: article.opensIn,
      // The author's current display name: renaming the user renames every byline (owner decision
      // 2026-11-09); article.byline_name is only the name at creation.
      bylineName: appUser.displayName,
      inProgress: article.inProgress,
      mediaOnly: article.mediaOnly,
      firstPublishedAt: article.firstPublishedAt,
      lastPublishedAt: article.lastPublishedAt,
      contentUpdatedAt: article.contentUpdatedAt,
      revisionId: articleRevision.id,
      title: articleRevision.title,
      dek: articleRevision.dek,
      bodyMd: articleRevision.bodyMd,
      deckPayload: articleFormat.publishedPayload,
      listenPayload: listenFormat.publishedPayload,
      htmlPayload: htmlFormat.publishedPayload,
      shareImageKey: mediaAsset.storageKey,
      shareImageMime: mediaAsset.mimeType,
      shareImageSha: mediaAsset.sha256,
    })
    .from(article)
    .innerJoin(articleRevision, onPublishedRevision)
    .innerJoin(appUser, eq(appUser.id, article.createdBy))
    .leftJoin(articleFormat, onTldr)
    .leftJoin(listenFormat, onListen)
    .leftJoin(htmlFormat, onHtml)
    .leftJoin(mediaAsset, and(eq(mediaAsset.id, article.shareImageId), eq(mediaAsset.siteId, article.siteId)))
    .where(and(publishedWhere(site.id), eq(article.slug, slug)))
    .limit(1);
  if (!row) return null;

  // Stage A: the body's /media/ images get width/height from media_asset (one query; the render
  // itself stays pure — spec/architecture.md §4).
  const srcs = mediaImageSrcs(row.bodyMd);
  const imageDims = srcs.length ? await loadImageDims(site.id, srcs) : null;
  const rendered = await getRenderedRevision(row.revisionId, {
    title: row.title,
    dek: row.dek,
    bodyMd: row.bodyMd,
    ...(imageDims && imageDims.size ? { imageDims } : {}),
  });
  const deck = published(readTldrPayload, row.deckPayload, 'public.deck_invalid', row.id);
  const listenPayload = published(readListenPayload, row.listenPayload, 'public.listen_invalid', row.id);
  const listen = listenPayload ? listenViewModel(listenPayload, rendered.paragraphs, row.slug) : null;
  const htmlPayload = published(readHtmlPayload, row.htmlPayload, 'public.html_invalid', row.id);
  const candidates = await getDb()
    .select({ slug: article.slug, title: articleRevision.title, firstPublishedAt: article.firstPublishedAt })
    .from(article)
    .innerJoin(articleRevision, onPublishedRevision)
    .where(publishedWhere(site.id));
  const publishedAt = row.firstPublishedAt as Date;

  return {
    articleId: row.id,
    article: {
      slug: row.slug,
      title: row.title,
      dek: row.dek,
      topic: row.topic,
      subtopic: row.subtopic,
      aiGenerated: row.aiGenerated,
      bylineName: row.bylineName,
      publishedLabel: fmtDate(publishedAt, site.timezone),
      updatedLabel: null, // revision history (content_updated_at label) is deferred
      inProgress: row.inProgress,
      mediaOnly: row.mediaOnly,
      plainMode: plainModeOf(row.opensIn, { read: rendered.blocks.length > 0, deck: deck != null, listen: listen != null, html: htmlPayload != null }),
      blocks: rendered.blocks,
      times: {
        read: rendered.stats.readMinutes,
        tldr: deckMinutes(row.title, row.dek, deck),
        listen: listen ? listenMinutes(listen.durationMs) : null,
      },
      deck: deck
        ? {
            slides: deck.slides.map(publicSlide),
            shareUrl: absolute(articlePath(row.slug) + '/tldr'),
          }
        : null,
      listen,
      html: htmlPayload ? { title: htmlPayload.title, content: htmlPayload.content, shareUrl: absolute(articlePath(row.slug) + '/html') } : null,
      correctionsHtml: null, // revision history (corrections) is deferred
      next: nextArticleOf(candidates as NextCandidate[], row.slug),
      articleUrl: absolute(articlePath(row.slug)),
    },
    publishedAt,
    updatedAt: row.contentUpdatedAt ?? row.lastPublishedAt ?? null,
    contentUpdatedAt: (row.contentUpdatedAt as Date | null) ?? null,
    site: { wordmark: site.wordmark, timezone: site.timezone },
    htmlText: htmlPayload ? htmlTextOf(htmlPayload) : null,
    shareImage:
      row.shareImageKey && row.shareImageMime && row.shareImageSha
        ? { storageKey: row.shareImageKey, mimeType: row.shareImageMime, sha256: row.shareImageSha }
        : null,
  };
}

/**
 * Cheap existence check for `/p/<slug>` (src/proxy.ts): true only when the slug is a published
 * article of the current site — the same filter `loadPublishedArticle` applies, without rendering.
 */
export async function publishedSlugExists(slug: string): Promise<boolean> {
  if (!isValidSlug(slug)) return false;
  const site = await getCurrentSite();
  const [row] = await getDb()
    .select({ id: article.id })
    .from(article)
    .where(and(publishedWhere(site.id), eq(article.slug, slug)))
    .limit(1);
  return Boolean(row);
}

/** The `ArticleViewModel` for a published slug, or null. */
export async function getPublishedArticle(slug: string): Promise<ArticleViewModel | null> {
  return (await loadPublishedArticle(slug))?.article ?? null;
}

/** One published article as a card, plus what the home page's Featured/Latest split needs. */
export interface PublishedCard {
  card: PostCardViewModel;
  slug: string;
  firstPublishedAt: Date;
  isFeatured: boolean;
  featuredRank: number | null;
}

/** Every published article of the current site as a card row, newest first (first-published date). */
export async function publishedCards(): Promise<PublishedCard[]> {
  const site = await getCurrentSite();
  const rows = await getDb()
    .select({
      id: article.id,
      slug: article.slug,
      topic: article.topic,
      subtopic: article.subtopic,
      aiGenerated: article.aiGenerated,
      opensIn: article.opensIn,
      inProgress: article.inProgress,
      mediaOnly: article.mediaOnly,
      isFeatured: article.isFeatured,
      featuredRank: article.featuredRank,
      firstPublishedAt: article.firstPublishedAt,
      title: articleRevision.title,
      dek: articleRevision.dek,
      deckPayload: articleFormat.publishedPayload,
      listenPayload: listenFormat.publishedPayload,
      bodyMd: articleRevision.bodyMd,
      // only whether HTML is published — not the (large) payload itself
      hasHtml: sql<boolean>`${htmlFormat.publishedPayload} is not null`,
    })
    .from(article)
    .innerJoin(articleRevision, onPublishedRevision)
    .leftJoin(articleFormat, onTldr)
    .leftJoin(listenFormat, onListen)
    .leftJoin(htmlFormat, onHtml)
    .where(publishedWhere(site.id))
    .orderBy(desc(article.firstPublishedAt), article.slug);

  return rows.map((r) => {
    const firstPublishedAt = r.firstPublishedAt as Date;
    const listen = published(readListenPayload, r.listenPayload, 'public.listen_invalid', r.id);
    const deck = published(readTldrPayload, r.deckPayload, 'public.deck_invalid', r.id);
    const readMinutes = estimateReadMinutes(r.bodyMd);
    return {
      slug: r.slug,
      firstPublishedAt,
      isFeatured: r.isFeatured,
      featuredRank: r.featuredRank,
      card: {
        slug: r.slug,
        title: r.title,
        dek: r.dek,
        topic: r.topic,
        subtopic: r.subtopic,
        aiGenerated: r.aiGenerated,
        publishedLabel: fmtDate(firstPublishedAt, site.timezone),
        inProgress: r.inProgress,
        mediaOnly: r.mediaOnly,
        hasHtml: Boolean(r.hasHtml),
        plainMode: plainModeOf(r.opensIn, { read: readMinutes != null, deck: deck != null, listen: listen != null, html: Boolean(r.hasHtml) }),
        times: {
          read: readMinutes,
          tldr: deckMinutes(r.title, r.dek, deck),
          // the published recording's minutes — never the draft's (spec/capabilities/listen-audio.md)
          listen: listen ? listenMinutes(listen.audio.durationMs) : null,
        },
      },
    };
  });
}

/**
 * A card's Read minutes without rendering the article: words of the Markdown with code blocks,
 * images, link targets and markup removed, at the article page's rate. Null for an empty body.
 */
export function estimateReadMinutes(bodyMd: string): number | null {
  const text = bodyMd
    .replace(/^```[\s\S]*?^```/gm, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\]\([^)]*\)/g, ']')
    .replace(/[#>*_`~\[\]|-]+/g, ' ');
  const words = countWords(text);
  return words === 0 ? null : Math.max(1, Math.ceil(words / WORDS_PER_MINUTE));
}

/** Home "Latest" / the archive: every published article as a card, newest first. */
export async function listPublishedPostCards(): Promise<PostCardViewModel[]> {
  return (await publishedCards()).map((r) => r.card);
}
