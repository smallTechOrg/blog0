import 'server-only';

import { createHash } from 'node:crypto';

import { and, eq } from 'drizzle-orm';

import type { B0IssueDto, HtmlInvalidDetails, HtmlStateDto } from '@/lib/api/dto';
import { serializeChildren, standaloneFile } from '@/lib/b0html/serialize';
import { snapshot } from '@/lib/b0html/snapshot';
import { LIMITS, VALIDATOR_VERSION } from '@/lib/b0html/spec';
import { setAttr, walk, type B0Element } from '@/lib/b0html/tree';
import { validateDocument, type B0Issue } from '@/lib/b0html/validate';

import { findArticle, findFormatRow, lockArticle, requireCurrentRevision, upsertFormatDraft, userNames } from '../articles/repo';
import { notFound, type ActorContext } from '../articles/service';
import { UNKNOWN_USER } from '../articles/views';
import { getConfig } from '../config';
import { getDb, type Executor } from '../db/client';
import { articleFormat, type ArticleRow } from '../db/schema';
import { htmlAdapter } from '../formats/html';
import { readHtmlPayload, type HtmlPayload } from '../formats/payload';
import { ApiError, payloadTooLarge } from '../http/api';
import { log } from '../log';
import { probeImage } from '../media/image-probe';
import { cleanOriginalFilename, readUpload, storeUpload, type UploadRules } from '../media/ingest';
import { insertMediaAsset } from '../media/repo';
import { getCurrentSite } from '../site/current';
import { siteOrigin, siteRuntimeUrl } from './kit';
import { extractPieces } from '@/lib/b0html/pieces';

import { markShareableParagraphs } from './paragraphs';
import { htmlTextOf, htmlTextOfTree } from './text';
import { parseB0Html } from './parse';

// HTML mode (SMA-91, spec/capabilities/html-mode.md): upload → validate (code, not AI) → move
// embedded images into the media library → rebuild → store the draft. A file with any error is
// rejected with the full issue list and nothing is stored. The uploaded bytes are never stored or
// served: only content re-serialised from the validated tree is (spec/b0html/format-v1.md §12).

const HTML = 'html';
const MIB = 1024 * 1024;

export const HTML_LIMITS = { maxBytes: LIMITS.fileBytes, maxImageBytes: LIMITS.imageBytes } as const;


function kitUrls(): HtmlStateDto['kit'] {
  const base = getConfig().publicBaseUrl.replace(/\/+$/, '');
  return { promptUrl: `${base}/b0/v1/prompt.txt`, starterUrl: `${base}/b0/v1/starter.html`, runtimeUrl: siteRuntimeUrl(), checkerVersion: VALIDATOR_VERSION };
}

function issueDto(i: B0Issue): B0IssueDto {
  return { severity: i.severity, code: i.code, message: i.message, line: i.line, column: i.column, path: i.path };
}

function invalid(errors: B0IssueDto[], warnings: B0IssueDto[]): ApiError {
  const n = errors.length;
  return new ApiError(
    'B0_INVALID',
    422,
    `The file doesn't follow the blog0 HTML format: ${n} problem${n === 1 ? '' : 's'}. Nothing was saved.`,
    { errors, warnings } satisfies HtmlInvalidDetails,
  );
}

const rules: UploadRules = {
  maxBytes: HTML_LIMITS.maxBytes,
  tooLarge: () => payloadTooLarge(HTML_LIMITS.maxBytes),
  empty: () => new ApiError('VALIDATION_FAILED', 400, 'That file is empty.', { fieldErrors: { file: ['The file is empty'] } }),
};

function decodeUtf8(buffer: Buffer): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(buffer);
  } catch {
    return null;
  }
}

function componentStats(doc: B0Element): HtmlPayload['stats'] {
  let elements = 0;
  const components: Record<string, number> = {};
  walk(doc, (el) => {
    elements++;
    if (el.name.startsWith('b0-') && el.name !== 'b0-doc') components[el.name] = (components[el.name] ?? 0) + 1;
  });
  return { elements: elements - 1, values: 0, components };
}

export interface UploadHtmlOptions {
  requestId?: string;
  now?: Date;
}

/**
 * Upload / replace the article's draft HTML. Returns the HTML state (status `ready`). A file that
 * fails validation throws 422 B0_INVALID with every issue; nothing is stored then.
 */
export async function uploadHtml(articleId: string, file: File, actor: ActorContext, options: UploadHtmlOptions = {}): Promise<HtmlStateDto> {
  const now = options.now ?? new Date();
  if (!(await findArticle(actor.siteId, articleId))) throw notFound(articleId);
  const context: Record<string, unknown> = { request_id: options.requestId, article_id: articleId, user_id: actor.user.id, bytes: file.size };

  try {
    const buffer = await readUpload(file, rules);
    const source = decodeUtf8(buffer);
    if (source === null) {
      throw invalid([{ severity: 'error', code: 'B0_NOT_B0HTML', message: 'The file is not UTF-8 text; save it as UTF-8 HTML.', line: null, column: null, path: 'file' }], []);
    }
    const origin = siteOrigin();
    const result = validateDocument(parseB0Html(source), { runtimeOrigins: [origin], mediaOrigins: [origin] });
    const errors = result.issues.filter((i) => i.severity === 'error').map(issueDto);
    const warnings = result.issues.filter((i) => i.severity === 'warning').map(issueDto);
    if (!result.ok || !result.doc || !result.model) {
      context.issues = errors.length;
      context.codes = [...new Set(errors.map((e) => e.code))].join(',');
      throw invalid(errors, warnings);
    }

    // Embedded images → media library (identical bytes stored once); src rewritten to /media/.
    const site = await getCurrentSite();
    const stored = new Map<string, { id: string; key: string }>();
    for (const image of result.images) {
      const bytes = Buffer.from(image.bytes);
      const sha = createHash('sha256').update(bytes).digest('hex');
      let asset = stored.get(sha);
      if (!asset) {
        const probe = probeImage(bytes);
        const imageRules: UploadRules = { maxBytes: HTML_LIMITS.maxImageBytes, tooLarge: () => payloadTooLarge(HTML_LIMITS.maxImageBytes), empty: rules.empty };
        const row = await storeUpload({ siteSlug: site.slug, kind: 'image', mime: probe.mime, buffer: bytes, rules: imageRules, now, requestId: options.requestId }, (put) =>
          insertMediaAsset({
            siteId: actor.siteId,
            kind: 'image',
            storageKey: put.key,
            originalFilename: cleanOriginalFilename(`${(file.name || 'explainer').replace(/\.html?$/i, '')}-image-${stored.size + 1}.${probe.mime.split('/')[1].replace('jpeg', 'jpg')}`),
            mimeType: probe.mime,
            byteSize: put.size,
            sha256: put.sha256,
            width: probe.width,
            height: probe.height,
            articleId,
            createdBy: actor.user.id,
          }),
        );
        asset = { id: row.id, key: row.storageKey };
        stored.set(sha, asset);
      }
      setAttr(image.el, 'src', `/media/${asset.key}`);
    }

    // live pieces first: they give id-less pieces an id, which the source and content must carry
    const pieces = extractPieces(result.doc, result.model);
    const stats = { ...componentStats(result.doc), values: result.model.values.size };
    const snap = snapshot(result.doc, result.model);
    // reader content only: paragraph bookmarks for sharing (the Download source stays as written)
    markShareableParagraphs(snap);
    const payloadBase = {
      version: 1 as const,
      validatorVersion: VALIDATOR_VERSION,
      title: result.title,
      description: result.description,
      source: serializeChildren(result.doc),
      content: serializeChildren(snap),
      text: htmlTextOfTree(snap),
      pieces,
      filename: cleanOriginalFilename(file.name, 'explainer.html'),
      bytes: buffer.length,
      imageAssetIds: [...stored.values()].map((a) => a.id),
      warnings: warnings.map((w) => ({ code: w.code, message: w.message, line: w.line, path: w.path })),
      stats,
    };

    await getDb().transaction(async (tx) => {
      const row = await lockArticle(tx, actor.siteId, articleId);
      if (!row) throw notFound(articleId);
      const revision = await requireCurrentRevision(actor.siteId, row, tx);
      const payload: HtmlPayload = { ...payloadBase, uploadFingerprint: revision.paragraphsFingerprint };
      await upsertFormatDraft(tx, actor.siteId, row.id, HTML, {
        draftPayload: payload,
        draftFingerprint: payload.uploadFingerprint,
        draftRevisionId: revision.id,
        draftUpdatedBy: actor.user.id,
        draftUpdatedAt: now,
        updatedAt: now,
      });
    });

    log.info('html.upload', {
      msg: 'html.upload ok',
      outcome: 'ok',
      ...context,
      bytes: buffer.length,
      images: stored.size,
      elements: stats.elements,
      values: stats.values,
      warnings: warnings.length,
    });
  } catch (error) {
    if (error instanceof ApiError && [400, 413, 415, 422].includes(error.status)) {
      log.info('html.upload', { msg: `html.upload rejected ${error.code}`, outcome: 'rejected', err_code: error.code, ...context });
    }
    throw error;
  }
  return getHtmlState(actor.siteId, articleId);
}

/** Remove the draft HTML (published HTML untouched; its images stay in the media library). Idempotent. */
export async function removeHtml(articleId: string, actor: ActorContext, options: { requestId?: string; now?: Date } = {}): Promise<HtmlStateDto> {
  const now = options.now ?? new Date();
  const removed = await getDb().transaction(async (tx) => {
    const row = await lockArticle(tx, actor.siteId, articleId);
    if (!row) throw notFound(articleId);
    const format = await findFormatRow(actor.siteId, row.id, HTML, tx);
    if (!format || !readHtmlPayload(format.draftPayload)) return false;
    await tx
      .update(articleFormat)
      .set({ draftPayload: null, draftFingerprint: null, draftRevisionId: null, draftUpdatedBy: actor.user.id, draftUpdatedAt: now, updatedAt: now })
      .where(and(eq(articleFormat.id, format.id), eq(articleFormat.siteId, actor.siteId)));
    return true;
  });
  if (removed) log.info('html.remove', { msg: 'html draft removed', request_id: options.requestId, article_id: articleId, user_id: actor.user.id });
  return getHtmlState(actor.siteId, articleId);
}

export async function getHtmlState(siteId: string, id: string): Promise<HtmlStateDto> {
  const row = await findArticle(siteId, id);
  if (!row) throw notFound(id);
  return buildHtmlState(siteId, row);
}

export async function buildHtmlState(siteId: string, row: ArticleRow, now: Date = new Date(), db: Executor = getDb()): Promise<HtmlStateDto> {
  const [revision, formatRow] = await Promise.all([requireCurrentRevision(siteId, row, db), findFormatRow(siteId, row.id, HTML, db)]);
  const draft = readHtmlPayload(formatRow?.draftPayload);
  const published = readHtmlPayload(formatRow?.publishedPayload);
  const status = htmlAdapter.computeStatus({ row: formatRow, currentRevision: revision, now }) as HtmlStateDto['status'];
  const names = await userNames(siteId, [formatRow?.draftUpdatedBy], db);
  return {
    status,
    draft: draft
      ? {
          title: draft.title,
          content: draft.content,
          warnings: draft.warnings.map((w) => ({ severity: 'warning', code: w.code, message: w.message, line: w.line, column: null, path: w.path })),
          stats: draft.stats,
          filename: draft.filename,
          bytes: draft.bytes,
          imageCount: draft.imageAssetIds.length,
          text: (({ markdown, words }) => ({ markdown, words }))(htmlTextOf(draft)),
          uploadedAt: (formatRow?.draftUpdatedAt ?? now).toISOString(),
          uploadedBy: (formatRow?.draftUpdatedBy && names.get(formatRow.draftUpdatedBy)) || UNKNOWN_USER,
        }
      : null,
    published:
      formatRow && published && formatRow.publishedAt
        ? { publishedAt: formatRow.publishedAt.toISOString(), sameAsDraft: draft !== null && draft.content === published.content }
        : null,
    limits: { maxFileMb: HTML_LIMITS.maxBytes / MIB, maxImageMb: HTML_LIMITS.maxImageBytes / MIB },
    kit: kitUrls(),
  };
}

/**
 * The draft as a complete, valid blog0 HTML file (the desk's Download): the rebuilt source wrapped
 * in the skeleton, images pointing at this site's absolute /media/ URLs so it works from disk.
 */
export async function downloadHtml(siteId: string, id: string): Promise<{ filename: string; body: string }> {
  const row = await findArticle(siteId, id);
  if (!row) throw notFound(id);
  const draft = readHtmlPayload((await findFormatRow(siteId, row.id, HTML))?.draftPayload);
  if (!draft) throw new ApiError('NOT_FOUND', 404, 'This article has no HTML draft to download.');
  const base = getConfig().publicBaseUrl.replace(/\/+$/, '');
  const content = draft.source.replace(/ src="\/media\//g, ` src="${base}/media/`);
  return {
    filename: draft.filename.toLowerCase().endsWith('.html') ? draft.filename : `${draft.filename}.html`,
    body: standaloneFile({ title: draft.title, description: draft.description, content, runtimeUrl: kitUrls().runtimeUrl }),
  };
}
