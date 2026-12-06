import 'server-only';

import { and, eq, isNull } from 'drizzle-orm';

import type {
  ArticleDetailDto,
  ArticleListItemDto,
  PreviewResultDto,
  PublishBlockedDetails,
  PublishBlockedReasonCode,
} from '@/lib/api/dto';
import type { RenderedArticle, RenderInput } from '@/lib/content/types';

import type { SessionUser } from '../auth/session';
import { getRenderedRevision } from '../content/cache';
import { renderArticle } from '../content/render';
import { getDb, type Tx } from '../db/client';
import { article, articleRevision, type ArticleRow, type RevisionRow } from '../db/schema';
import { formatAdapters } from '../formats';
import { readHtmlPayload, readTldrPayload } from '../formats/payload';
import { ApiError } from '../http/api';
import { log } from '../log';
import { audioRefOf, deleteAssetIfUnreferenced, deleteStoredFiles } from '../media/cleanup';
import { onArticleFirstPublished } from '../newsletter/issues/triggers';
import { resolveShareImage } from '../og/share-image';
import {
  findArticle,
  findRevision,
  formatRows,
  latestGenerations,
  listArticlesWithRevision,
  lockArticle,
  nextRevisionNumber,
  requireCurrentRevision,
  slugInUse,
  takenSlugs,
  userNames,
} from './repo';
import { rebaseDeckOnRevision } from './deck-rebase';
import type { CreateArticleBody, UpdateArticleBody } from './schemas';
import { slugify, uniqueSlug } from './slug';
import { buildArticleDetail, buildChips, renderRevision, toListItem } from './views';

// Article lifecycle (spec/architecture.md §3): create (revision 1), save (a revision only when
// title/dek/body changed), publish/unpublish, delete a never-published draft. Publishing never
// calls the AI.

export interface ActorContext {
  siteId: string;
  user: SessionUser;
}

export function notFound(id: string): ApiError {
  return new ApiError('NOT_FOUND', 404, `Article ${String(id).slice(0, 40)} not found.`);
}

function pgCode(error: unknown): string | undefined {
  const e = error as { code?: unknown; cause?: { code?: unknown } } | null;
  const code = e?.code ?? e?.cause?.code;
  return typeof code === 'string' ? code : undefined;
}

// ---------------------------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------------------------

export async function previewArticle(input: RenderInput): Promise<PreviewResultDto> {
  const rendered = await renderArticle(input);
  return {
    blocks: rendered.blocks,
    warnings: rendered.warnings,
    stats: rendered.stats,
    sentenceCount: rendered.sentences.length,
  };
}

// ---------------------------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------------------------

export async function listArticles(siteId: string, now: Date = new Date()): Promise<ArticleListItemDto[]> {
  const db = getDb();
  const rows = await listArticlesWithRevision(siteId, db);
  const ids = rows.map((r) => r.article.id);
  const [formats, gens, names] = await Promise.all([
    formatRows(siteId, ids, db),
    latestGenerations(siteId, ids, 'tldr', db),
    userNames(siteId, rows.map((r) => r.revision?.createdBy), db),
  ]);
  const items: ArticleListItemDto[] = [];
  for (const { article: a, revision } of rows) {
    if (!revision) continue; // only possible mid-create inside a transaction
    items.push(
      toListItem({
        article: a,
        revision,
        names,
        chips: buildChips({
          article: a,
          revision,
          rows: formats.filter((f) => f.articleId === a.id),
          latestTldrGeneration: gens.get(a.id) ?? null,
          now,
        }),
      }),
    );
  }
  return items;
}

export async function getArticleDetail(siteId: string, id: string): Promise<ArticleDetailDto> {
  const row = await findArticle(siteId, id);
  if (!row) throw notFound(id);
  return buildArticleDetail(siteId, row);
}

// ---------------------------------------------------------------------------------------------
// Create + save
// ---------------------------------------------------------------------------------------------

async function insertRevision(
  tx: Tx,
  args: { siteId: string; articleId: string; userId: string; content: RenderInput },
): Promise<RevisionRow> {
  const rendered = await renderArticle(args.content);
  const number = await nextRevisionNumber(tx, args.siteId, args.articleId);
  const [rev] = await tx
    .insert(articleRevision)
    .values({
      siteId: args.siteId,
      articleId: args.articleId,
      number,
      title: args.content.title,
      dek: args.content.dek,
      bodyMd: args.content.bodyMd,
      bodyFingerprint: rendered.fingerprints.body,
      paragraphsFingerprint: rendered.fingerprints.paragraphs,
      sentencesFingerprint: rendered.fingerprints.sentences,
      wordCount: rendered.stats.words,
      eligibleSentenceCount: rendered.sentences.length,
      createdBy: args.userId,
    })
    .returning();
  // Prime the render cache (revisions are immutable; harmless if the transaction rolls back).
  void getRenderedRevision(rev.id, args.content).catch(() => {});
  return rev;
}

export async function createArticle(ctx: ActorContext, body: CreateArticleBody): Promise<ArticleDetailDto> {
  const content: RenderInput = { title: body.title, dek: body.dek ?? '', bodyMd: body.bodyMd ?? '' };
  const base = slugify(content.title);
  const db = getDb();

  for (let attempt = 1; ; attempt += 1) {
    try {
      const id = await db.transaction(async (tx) => {
        const slug = uniqueSlug(base, await takenSlugs(ctx.siteId, base, null, tx));
        const [row] = await tx
          .insert(article)
          .values({
            siteId: ctx.siteId,
            slug,
            topic: body.topic ?? '',
            subtopic: body.subtopic ?? '',
            bylineName: ctx.user.displayName,
            createdBy: ctx.user.id,
          })
          .returning({ id: article.id });
        const rev = await insertRevision(tx, { siteId: ctx.siteId, articleId: row.id, userId: ctx.user.id, content });
        await tx.update(article).set({ currentRevisionId: rev.id }).where(and(eq(article.id, row.id), eq(article.siteId, ctx.siteId)));
        return row.id;
      });
      return getArticleDetail(ctx.siteId, id);
    } catch (error) {
      // Two creates racing for the same derived slug: the loser retries with a fresh suffix.
      if (pgCode(error) === '23505' && attempt < 3) continue;
      throw error;
    }
  }
}

/** The current revision, or 409 CONFLICT naming who saved a newer one when it is not `revisionId`. */
async function assertCurrentRevision(tx: Tx, siteId: string, row: ArticleRow, revisionId: string): Promise<RevisionRow> {
  const current = await requireCurrentRevision(siteId, row, tx);
  if (current.id === revisionId) return current;
  const savedBy = (await userNames(siteId, [current.createdBy], tx)).get(current.createdBy) ?? 'another writer';
  throw new ApiError(
    'CONFLICT',
    409,
    `A newer version (rev ${current.number}) was saved by ${savedBy} at ${current.createdAt.toISOString()}. Reload to see it — nothing was overwritten.`,
    { currentRevisionId: current.id, currentRevisionNumber: current.number, savedBy },
  );
}

export async function updateArticle(
  ctx: ActorContext,
  id: string,
  body: UpdateArticleBody,
): Promise<{ article: ArticleDetailDto; revisionCreated: boolean }> {
  try {
    const revisionCreated = await getDb().transaction(async (tx) => {
      const row = await lockArticle(tx, ctx.siteId, id);
      if (!row) throw notFound(id);
      const current = await assertCurrentRevision(tx, ctx.siteId, row, body.baseRevisionId);

      const content: RenderInput = {
        title: body.title ?? current.title,
        dek: body.dek ?? current.dek,
        bodyMd: body.bodyMd ?? current.bodyMd,
      };
      const contentChanged =
        content.title !== current.title || content.dek !== current.dek || content.bodyMd !== current.bodyMd;

      const patch: Partial<typeof article.$inferInsert> = {};
      if (body.topic !== undefined && body.topic !== row.topic) patch.topic = body.topic;
      if (body.subtopic !== undefined && body.subtopic !== row.subtopic) patch.subtopic = body.subtopic;
      if (body.aiGenerated !== undefined && body.aiGenerated !== row.aiGenerated) patch.aiGenerated = body.aiGenerated;
      if (body.opensIn !== undefined && body.opensIn !== row.opensIn) patch.opensIn = body.opensIn;
      if (body.shareImage !== undefined) {
        const shareImageId = await resolveShareImage(ctx.siteId, body.shareImage, tx);
        if (shareImageId !== row.shareImageId) patch.shareImageId = shareImageId;
      }
      if (body.isFeatured !== undefined && body.isFeatured !== row.isFeatured) patch.isFeatured = body.isFeatured;
      if (body.featuredRank !== undefined && body.featuredRank !== row.featuredRank) patch.featuredRank = body.featuredRank;
      if (body.inProgress !== undefined && body.inProgress !== row.inProgress) patch.inProgress = body.inProgress;
      if (body.mediaOnly !== undefined && body.mediaOnly !== row.mediaOnly) patch.mediaOnly = body.mediaOnly;

      if (body.slug !== undefined && body.slug !== row.slug) {
        if (row.firstPublishedAt) {
          throw new ApiError('SLUG_LOCKED', 409, `The slug can't change after the first publish (it stays '${row.slug}').`);
        }
        if (await slugInUse(ctx.siteId, body.slug, row.id, tx)) {
          throw new ApiError('SLUG_TAKEN', 409, `The slug '${body.slug}' is already used by another article.`);
        }
        patch.slug = body.slug;
        patch.slugIsCustom = true;
      } else if (body.slug === undefined && !row.slugIsCustom && !row.firstPublishedAt && content.title !== current.title) {
        // Never published + slug never set by hand → the slug follows the title.
        const base = slugify(content.title);
        const derived = uniqueSlug(base, await takenSlugs(ctx.siteId, base, row.id, tx));
        if (derived !== row.slug) patch.slug = derived;
      }

      if (contentChanged) {
        const rev = await insertRevision(tx, { siteId: ctx.siteId, articleId: row.id, userId: ctx.user.id, content });
        patch.currentRevisionId = rev.id;
        await rebaseDeckOnRevision(tx, ctx.siteId, row.id, rev);
      }
      if (Object.keys(patch).length > 0) {
        await tx.update(article).set(patch).where(and(eq(article.id, row.id), eq(article.siteId, ctx.siteId)));
      }
      return contentChanged;
    });
    return { article: await getArticleDetail(ctx.siteId, id), revisionCreated };
  } catch (error) {
    if (pgCode(error) === '23505') throw new ApiError('SLUG_TAKEN', 409, 'That slug was just taken by another article — try another.');
    throw error;
  }
}

// ---------------------------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------------------------

export async function deleteArticle(ctx: ActorContext, id: string): Promise<{ deleted: true }> {
  const row = await findArticle(ctx.siteId, id);
  if (!row) throw notFound(id);
  const deleted = await getDb()
    .delete(article)
    .where(and(eq(article.id, row.id), eq(article.siteId, ctx.siteId), isNull(article.firstPublishedAt)))
    .returning({ id: article.id });
  if (deleted.length === 0) {
    throw new ApiError('NOT_DELETABLE', 409, 'This article has been published, so it can’t be deleted. Unpublish it to hide it from readers.');
  }
  return { deleted: true };
}

// ---------------------------------------------------------------------------------------------
// Publish / unpublish
// ---------------------------------------------------------------------------------------------

type Reason = PublishBlockedDetails['reasons'][number];

async function publishReasons(
  siteId: string,
  row: ArticleRow,
  revision: RevisionRow,
  rendered: RenderedArticle,
  tx: Tx,
): Promise<Reason[]> {
  const reasons: Reason[] = [];
  if (revision.title.trim() === '') reasons.push({ code: 'TITLE_REQUIRED', message: 'Add a title before publishing.' });
  if (row.topic.trim() === '') reasons.push({ code: 'TOPIC_REQUIRED', message: 'Choose a topic before publishing.' });
  const rows = await formatRows(siteId, [row.id], tx);
  // SMA-91: an article whose content is its HTML mode needs no Read body (like a slideshow post).
  const hasHtml = readHtmlPayload(rows.find((r) => r.kind === 'html')?.draftPayload) !== null;
  if (revision.bodyMd.trim() === '' && !row.mediaOnly && !hasHtml) {
    reasons.push({ code: 'BODY_REQUIRED', message: 'The article body is empty. Write the article, or upload an HTML version on the HTML tab.' });
  }
  if (row.mediaOnly && !readTldrPayload(rows.find((r) => r.kind === 'tldr')?.draftPayload)) {
    reasons.push({ code: 'DECK_REQUIRED', message: 'A slideshow post needs a TLDR deck — add at least one slide.' });
  }
  for (const adapter of formatAdapters()) {
    const check = adapter.validateForPublish({ row: rows.find((r) => r.kind === adapter.kind) ?? null, revision, rendered });
    if (!check.ok) {
      // Only TLDR blocks (sids); Listen never blocks publishing.
      const details = (check.details ?? {}) as { sids?: string[] };
      reasons.push({
        code: check.code as PublishBlockedReasonCode,
        message: check.message,
        ...(details.sids ? { sids: details.sids } : {}),
      });
    }
  }
  return reasons;
}

export async function publishArticle(
  ctx: ActorContext,
  id: string,
  revisionId: string,
  now: Date = new Date(),
  options: { requestId?: string } = {},
): Promise<ArticleDetailDto> {
  const { removedKey: staleKey, firstPublish } = await getDb().transaction(async (tx) => {
    const row = await lockArticle(tx, ctx.siteId, id);
    if (!row) throw notFound(id);
    const revision = await assertCurrentRevision(tx, ctx.siteId, row, revisionId);
    const rendered = await renderRevision(revision);

    const reasons = await publishReasons(ctx.siteId, row, revision, rendered, tx);
    if (reasons.length > 0) {
      throw new ApiError(
        'PUBLISH_BLOCKED',
        422,
        `This article can't be published yet: ${reasons.map((r) => r.message).join(' ')}`,
        { reasons } satisfies PublishBlockedDetails,
      );
    }

    let contentUpdatedAt = row.contentUpdatedAt;
    if (row.firstPublishedAt && row.publishedRevisionId && row.publishedRevisionId !== revision.id) {
      const previous = await findRevision(ctx.siteId, row.publishedRevisionId, tx);
      if (!previous || previous.bodyFingerprint !== revision.bodyFingerprint) contentUpdatedAt = now;
    }

    await tx
      .update(article)
      .set({
        status: 'published',
        publishedRevisionId: revision.id,
        firstPublishedAt: row.firstPublishedAt ?? now,
        lastPublishedAt: now,
        contentUpdatedAt,
      })
      .where(and(eq(article.id, row.id), eq(article.siteId, ctx.siteId)));

    const rows = await formatRows(ctx.siteId, [row.id], tx);
    // The recording the live Listen served before this publish (spec/capabilities/listen-audio.md
    // file lifecycle): once the publish replaces or clears it, its row goes in this transaction and
    // its file after commit — unless some payload still references the key.
    const previousPublished = audioRefOf(rows.find((r) => r.kind === 'listen')?.publishedPayload);
    for (const adapter of formatAdapters()) {
      await adapter.publish(tx, { row: rows.find((r) => r.kind === adapter.kind) ?? null, revision, userId: ctx.user.id, now });
    }
    let removedKey: string | null = null;
    if (previousPublished) {
      const cleanup = await deleteAssetIfUnreferenced(ctx.siteId, previousPublished.assetId, { db: tx });
      removedKey = cleanup.key;
      if (cleanup.outcome === 'deleted') {
        log.info('media.remove', {
          msg: 'superseded published recording deleted on publish',
          request_id: options.requestId,
          article_id: row.id,
          asset_id: previousPublished.assetId,
          key: cleanup.key,
          user_id: ctx.user.id,
        });
      }
    }
    log.info('article.publish', {
      article_id: row.id,
      revision_id: revision.id,
      revision_number: revision.number,
      user_id: ctx.user.id,
      first_publish: row.firstPublishedAt === null,
    });
    return { removedKey, firstPublish: row.firstPublishedAt === null };
  });
  await deleteStoredFiles([staleKey], { requestId: options.requestId });
  // Newsletter (spec/architecture.md §13.5): after commit, first publish only; never throws.
  if (firstPublish) await onArticleFirstPublished({ siteId: ctx.siteId, articleId: id, now, requestId: options.requestId });
  return getArticleDetail(ctx.siteId, id);
}

export async function unpublishArticle(ctx: ActorContext, id: string): Promise<ArticleDetailDto> {
  const row = await findArticle(ctx.siteId, id);
  if (!row) throw notFound(id);
  if (row.status === 'published') {
    await getDb()
      .update(article)
      .set({ status: 'draft' })
      .where(and(eq(article.id, row.id), eq(article.siteId, ctx.siteId)));
    log.info('article.unpublish', { article_id: row.id, user_id: ctx.user.id });
  }
  return getArticleDetail(ctx.siteId, id);
}

