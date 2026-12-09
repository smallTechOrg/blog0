import 'server-only';

import { and, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { IssuePost, IssuePostFormat } from '@/lib/api/dto';
import { fmtDate } from '@/lib/format-date';
import { listenMinutes } from '@/lib/listen/marks';
import { modeOrder, plainModeOf, type PlainMode } from '@/lib/opens-in';
import { authorshipLabel } from '@/components/site/AuthorshipTag';

import { getConfig } from '../../config';
import { getRenderedRevision } from '../../content';
import type { Executor } from '../../db/client';
import { appUser, article, articleFormat, articleRevision } from '../../db/schema';
import { readHtmlPayload, readListenPayload, readTldrPayload } from '../../formats/payload';
import { ApiError } from '../../http/api';
import { articlePath, deckMinutes, publishedWhere } from '../../public/articles';

import { excerptFrom } from './excerpt';

// Issue post snapshots (spec/architecture.md §13.5 snapshot.ts): built from the PUBLISHED revision
// and the PUBLISHED format payloads only — exactly what a reader sees — with absolute links under
// BLOG0_PUBLIC_BASE_URL. A draft issue re-snapshots on every preview; a sent one is frozen.

const listenFormat = alias(articleFormat, 'issue_listen_format');
const htmlFormat = alias(articleFormat, 'issue_html_format');

function absolute(path: string): string {
  return getConfig().publicBaseUrl.replace(/\/+$/, '') + path;
}

export function postsInvalid(articleIds: string[], message: string): ApiError {
  return new ApiError('ISSUE_POSTS_INVALID', 422, message, { articleIds });
}

/**
 * `IssuePost[]` in the order given. Duplicates, unknown or unpublished ids → 422
 * `ISSUE_POSTS_INVALID` with `details.articleIds` naming the offending ids.
 */
export async function snapshotPosts(db: Executor, siteId: string, articleIds: string[], timezone: string): Promise<IssuePost[]> {
  const dupes = articleIds.filter((id, i) => articleIds.indexOf(id) !== i);
  if (dupes.length > 0) throw postsInvalid([...new Set(dupes)], 'Each article can appear only once in an issue.');
  if (articleIds.length === 0) return [];

  const rows = await db
    .select({
      id: article.id,
      slug: article.slug,
      topic: article.topic,
      aiGenerated: article.aiGenerated,
      opensIn: article.opensIn,
      mediaOnly: article.mediaOnly,
      // the author's current display name, as on the article page
      bylineName: appUser.displayName,
      firstPublishedAt: article.firstPublishedAt,
      revisionId: articleRevision.id,
      title: articleRevision.title,
      dek: articleRevision.dek,
      bodyMd: articleRevision.bodyMd,
      deckPayload: articleFormat.publishedPayload,
      listenPayload: listenFormat.publishedPayload,
      // SMA-91: an HTML-only article's excerpt comes from its explainer's text version
      htmlLead: sql<string | null>`${htmlFormat.publishedPayload} -> 'text' ->> 'lead'`,
      htmlPayload: htmlFormat.publishedPayload,
    })
    .from(article)
    .innerJoin(articleRevision, eq(articleRevision.id, article.publishedRevisionId))
    .innerJoin(appUser, eq(appUser.id, article.createdBy))
    .leftJoin(articleFormat, and(eq(articleFormat.articleId, article.id), eq(articleFormat.kind, 'tldr')))
    .leftJoin(listenFormat, and(eq(listenFormat.articleId, article.id), eq(listenFormat.kind, 'listen')))
    .leftJoin(htmlFormat, and(eq(htmlFormat.articleId, article.id), eq(htmlFormat.kind, 'html')))
    .where(and(publishedWhere(siteId), inArray(article.id, articleIds)));

  const byId = new Map(rows.map((r) => [r.id, r]));
  const missing = articleIds.filter((id) => !byId.has(id));
  if (missing.length > 0) throw postsInvalid(missing, 'Only published articles can go in an issue.');

  const posts: IssuePost[] = [];
  for (const id of articleIds) {
    const r = byId.get(id)!;
    const rendered = await getRenderedRevision(r.revisionId, { title: r.title, dek: r.dek, bodyMd: r.bodyMd });
    const path = articlePath(r.slug);
    const deck = readTldrPayload(r.deckPayload);
    const listen = readListenPayload(r.listenPayload);
    const html = readHtmlPayload(r.htmlPayload);
    const has: Record<PlainMode, boolean> = {
      read: rendered.blocks.length > 0 && !r.mediaOnly,
      deck: deck != null,
      listen: listen != null && !r.mediaOnly,
      html: html != null,
    };
    const tldrUrl = deck ? absolute(`${path}/tldr`) : null;
    const listenUrl = listen ? absolute(`${path}/listen`) : null;
    const format: Record<PlainMode, IssuePostFormat> = {
      read: { label: 'Read', url: absolute(`${path}/read`), detail: `${rendered.stats.readMinutes} min` },
      deck: { label: 'TLDR', url: tldrUrl ?? '', detail: minutes(deckMinutes(r.title, r.dek, deck)) },
      listen: { label: 'Listen', url: listenUrl ?? '', detail: listen ? minutes(listenMinutes(listen.audio.durationMs)) : '' },
      html: { label: 'HTML', url: absolute(`${path}/html`), detail: 'interactive' },
    };
    const plain = plainModeOf(r.opensIn, has);
    posts.push({
      articleId: r.id,
      slug: r.slug,
      title: r.title,
      dek: r.dek,
      excerpt: excerptFrom(rendered.paragraphs) || excerptFrom(r.htmlLead ? [{ kind: 'p', text: r.htmlLead }] : []),
      topic: r.topic ?? '',
      publishedLabel: r.firstPublishedAt ? fmtDate(r.firstPublishedAt, timezone) : '',
      readUrl: absolute(path),
      tldrUrl,
      listenUrl,
      byline: (r.bylineName ?? '').trim(),
      authorship: authorshipLabel(r.aiGenerated),
      formats: modeOrder(plain)
        .filter((m) => has[m])
        .map((m) => format[m]),
    });
  }
  return posts;
}

function minutes(n: number | null): string {
  return n != null ? `${n} min` : '';
}

/** The stored jsonb snapshot, typed (rows are written only by this module's output). */
export function postsOf(raw: unknown): IssuePost[] {
  return Array.isArray(raw) ? (raw as IssuePost[]) : [];
}
