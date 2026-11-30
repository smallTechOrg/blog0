import 'server-only';

import { and, eq } from 'drizzle-orm';

import type { DeckImageDto, DeckInvalidDetails, DeckSlideDto, GenerationDto, SentenceDto, TldrStateDto } from '@/lib/api/dto';
import type { RenderedArticle } from '@/lib/content/types';

import { getAi, isAiConfigured, setAiForTests } from '../ai/provider';
import { getDb, type Executor } from '../db/client';
import { aiGeneration, articleFormat, type AiGenerationRow, type ArticleRow, type RevisionRow } from '../db/schema';
import { reconcileSlides } from '@/lib/deck/reconcile';
import { readTldrPayload, TLDR_MIN_SLIDES, type TldrPayload, type TldrSlide } from '../formats/payload';
import { tldrAdapter } from '../formats/tldr';
import { GENERATION_STALE_MS, isGenerationActive } from '../formats/types';
import { ApiError } from '../http/api';
import { computeBounds } from '../jev/bounds';
import { buildState, guardInput, jevInputFromRendered } from '../jev/build-input';
import { RANK_PROMPT_VERSION } from '../jev/prompt';
import { runJev } from '../jev/run';
import type { JevErrorCode, JevResult } from '../jev/state';
import type { LlmClient } from '../llm/types';
import {
  findArticle,
  findFormatRow,
  latestGeneration,
  latestSucceededGeneration,
  lockArticle,
  requireCurrentRevision,
  upsertFormatDraft,
  userNames,
} from './repo';
import type { SaveDeckBody } from './schemas';
import { findMediaAsset } from '../media/repo';
import { loadArticleImageAssets } from '../public/image-dims';
import { rebaseDeckOnRevision } from './deck-rebase';
import { notFound, type ActorContext } from './service';
import { liveSlide, tldrSource, withLivePieces } from './tldr-source';
import { iso, UNKNOWN_USER } from './views';

// TLDR (spec/architecture.md §3 "Generate", "Relevance in the editor", "Deck edit"): the editor's
// TLDR state, the generation row, the AI ranking call (SMA-44: the site's AI provider) and the
// draft deck. The model only returns a relevance
// score per sentence id we issued; every slide's text is taken from the server's own sentence list.
// Scores live only in ai_generation.output.scores; the editor reads the latest succeeded row.

const ABANDONED_CODE = 'GENERATION_ABANDONED';
const ABANDONED_MESSAGE = 'This generation never finished (the server may have restarted) — try again.';

const TLDR = 'tldr';
const TASK = 'tldr.rank';
/** Each stored raw response body is capped (spec/data.md → ai_generation.output). */
const RAW_OUTPUT_MAX_CHARS = 50_000;

/** HTTP status per ranking/LLM error code (spec/api.md → Error codes). */
const JEV_ERROR_STATUS: Record<JevErrorCode, number> = {
  JEV_NO_SENTENCES: 422,
  JEV_INPUT_TOO_LONG: 422,
  LLM_AUTH: 502,
  LLM_INSUFFICIENT_CREDITS: 502,
  LLM_MODEL_NOT_FOUND: 502,
  LLM_INVALID_OUTPUT: 502,
  LLM_RATE_LIMITED: 503,
  LLM_UNAVAILABLE: 503,
  LLM_TIMEOUT: 503,
};

// ---------------------------------------------------------------------------------------------
// Test seam: error-path/structure tests may swap the LLM transport. Never used on real-key paths.
// ---------------------------------------------------------------------------------------------

export interface JevDepsOverride {
  llm: LlmClient;
  model?: string;
}

/** Swaps the site's AI provider for a stub client (src/server/ai/provider.ts → setAiForTests). */
export function setJevDepsForTests(override: JevDepsOverride): void {
  setAiForTests({ client: override.llm, model: override.model });
}

export function resetJevDepsForTests(): void {
  setAiForTests(null);
}

// ---------------------------------------------------------------------------------------------


/**
 * A deck saved before SMA-52 may read `stale` only because the article's sentence ids moved. Opening
 * the editor re-attaches its slides to the current text (idempotent); a deck with a line whose text is
 * really gone stays stale.
 */
async function healStaleDeck(siteId: string, articleId: string, revision: RevisionRow): Promise<void> {
  const formatRow = await findFormatRow(siteId, articleId, TLDR);
  if (!formatRow?.draftPayload || formatRow.draftFingerprint === revision.sentencesFingerprint) return;
  await getDb().transaction((tx) => rebaseDeckOnRevision(tx, siteId, articleId, revision));
}

function mediaUrl(key: string): string {
  return `/media/${key}`;
}

function toImageDto(image: NonNullable<TldrSlide['image']>): DeckImageDto {
  return { ...image, url: mediaUrl(image.key) };
}

export async function getTldrState(siteId: string, id: string): Promise<TldrStateDto> {
  const row = await findArticle(siteId, id);
  if (!row) throw notFound(id);
  return buildTldrState(siteId, row);
}

function draftOf(ctx: ActorContext, payload: TldrPayload | null, revisionId: string | null, fingerprint: string | null) {
  return { draftPayload: payload, draftRevisionId: revisionId, draftFingerprint: fingerprint, draftUpdatedBy: ctx.user.id, draftUpdatedAt: new Date() };
}

function conflict(): ApiError {
  return new ApiError('CONFLICT', 409, 'The article changed since you opened it — reload to work on the latest saved version.');
}

export async function generateTldr(
  ctx: ActorContext,
  id: string,
  revisionId: string,
  requestId: string,
): Promise<{ tldr: TldrStateDto; generation: GenerationDto }> {
  const db = getDb();

  // 0. No AI provider set up: refuse before any row or call exists (LLM_NOT_CONFIGURED, 503).
  const { client: llm, model } = await getAi(ctx.siteId);

  // 1. Revision must be current; guard the input BEFORE any row or call exists.
  const row = await findArticle(ctx.siteId, id);
  if (!row) throw notFound(id);
  if (row.currentRevisionId !== revisionId) throw conflict();
  const revision = await requireCurrentRevision(ctx.siteId, row);
  // the body's sentences — or, for an HTML-only article, the explainer's text version
  const source = await tldrSource(ctx.siteId, row.id, revision);
  const rendered = source.rendered;
  const input = jevInputFromRendered({
    articleId: row.id,
    revisionId: revision.id,
    title: revision.title,
    dek: revision.dek,
    rendered,
    requestId,
  });
  const bounds = computeBounds(input.sentences);
  const guard = guardInput(input, buildState(input));
  if (guard) throw new ApiError(guard.code, JEV_ERROR_STATUS[guard.code], guard.message);

  // 2. One run per article: lock the article row, refuse while a young `running` row exists.
  const now = new Date();
  const generation = await db.transaction(async (tx) => {
    const locked = await lockArticle(tx, ctx.siteId, id);
    if (!locked) throw notFound(id);
    if (locked.currentRevisionId !== revisionId) throw conflict();
    const latest = await latestGeneration(ctx.siteId, id, TLDR, tx);
    if (isGenerationActive(latest, now)) {
      throw new ApiError(
        'GENERATION_IN_PROGRESS',
        409,
        'The AI is already ranking this article — wait for it to finish.',
        { generationId: latest!.id, retryAfterSec: Math.ceil((GENERATION_STALE_MS - (now.getTime() - latest!.startedAt.getTime())) / 1000) },
      );
    }
    const [inserted] = await tx
      .insert(aiGeneration)
      .values({
        siteId: ctx.siteId,
        articleId: id,
        revisionId: revision.id,
        formatKind: TLDR,
        task: TASK,
        status: 'running',
        requestedBy: ctx.user.id,
        startedAt: now,
        model,
        promptVersion: RANK_PROMPT_VERSION,
        inputFingerprint: revision.sentencesFingerprint,
        sentenceCount: input.sentences.length,
        boundMin: bounds.min,
        boundMax: bounds.max,
      })
      .returning();
    return inserted;
  });

  // 3. The model call happens outside any transaction.
  let result: JevResult;
  try {
    result = await runJev(input, {
      llm,
      model,
      now: () => performance.now(),
    });
  } catch (error) {
    await db
      .update(aiGeneration)
      .set({ status: 'failed', finishedAt: new Date(), errorCode: 'INTERNAL', errorMessage: 'Unexpected error while ranking with the AI.' })
      .where(and(eq(aiGeneration.id, generation.id), eq(aiGeneration.siteId, ctx.siteId)));
    throw error;
  }

  const usage = {
    attempts: result.batches, // decisions requests sent
    promptTokens: result.usage.inputTokens,
    completionTokens: result.usage.outputTokens,
    totalTokens: result.usage.totalTokens,
    costUsd: result.usage.costUsd,
    latencyMs: result.latencyMs,
    providerGenerationIds: result.usage.providerGenerationIds,
    finishedAt: new Date(),
  };

  // 4a. Failure: record it; the existing draft deck is untouched.
  if (!result.ok) {
    const [failed] = await db
      .update(aiGeneration)
      .set({
        ...usage,
        status: 'failed',
        errorCode: result.error.code,
        errorMessage: result.error.message,
        output: result.rawOutputs.length > 0 ? { rawOutputs: result.rawOutputs.map((r) => r.slice(0, RAW_OUTPUT_MAX_CHARS)) } : null,
      })
      .where(and(eq(aiGeneration.id, generation.id), eq(aiGeneration.siteId, ctx.siteId)))
      .returning();
    const names = await userNames(ctx.siteId, [failed.requestedBy]);
    throw new ApiError(result.error.code, JEV_ERROR_STATUS[result.error.code], result.error.message, {
      generation: toGenerationDto(failed, names),
    });
  }

  // 4b. Success: record usage + every score, replace the draft deck with the top k built from OUR
  // sentences (document order).
  const bySid = new Map(input.sentences.map((s) => [s.sid, s]));
  const lines: TldrSlide[] = result.selected.map((p) => ({ sid: p.sid, text: bySid.get(p.sid)!.text, source: 'jev' }));
  const payload: TldrPayload = {
    // TLDR live slides: an HTML-only article's deck gets the explainer's pieces among its lines
    slides: source.fromHtml ? withLivePieces(lines, rendered.lines, source.pieces) : lines,
    generationId: generation.id,
  };
  const output: RankOutput = {
    scores: result.scores.map(({ index, sid, relevance }) => ({ index, sid, relevance })),
    selected: result.selected.map((p) => p.sid),
    k: result.k,
    batches: result.batches,
  };
  let succeeded: AiGenerationRow | undefined;
  await db.transaction(async (tx) => {
    [succeeded] = await tx
      .update(aiGeneration)
      .set({
        ...usage,
        status: 'succeeded',
        output,
      })
      .where(and(eq(aiGeneration.id, generation.id), eq(aiGeneration.siteId, ctx.siteId)))
      .returning();
    await upsertFormatDraft(tx, ctx.siteId, id, TLDR, draftOf(ctx, payload, revision.id, revision.sentencesFingerprint));
  });

  const fresh = await findArticle(ctx.siteId, id);
  const names = await userNames(ctx.siteId, [succeeded!.requestedBy]);
  return { tldr: await buildTldrState(ctx.siteId, fresh ?? row), generation: toGenerationDto(succeeded!, names) };
}

export async function saveDeck(ctx: ActorContext, id: string, body: SaveDeckBody): Promise<TldrStateDto> {
  await getDb().transaction(async (tx) => {
    const row = await lockArticle(tx, ctx.siteId, id);
    if (!row) throw notFound(id);
    if (row.currentRevisionId !== body.revisionId) throw conflict();
    const revision = await requireCurrentRevision(ctx.siteId, row, tx);
    const source = await tldrSource(ctx.siteId, id, revision, tx);
    const rendered = source.rendered;
    const piecesByRef = new Map(source.pieces.map((p) => [p.ref, p]));
    const existingDraft = readTldrPayload((await findFormatRow(ctx.siteId, id, TLDR, tx))?.draftPayload);
    const keptLive = new Map((existingDraft?.slides ?? []).filter((s) => s.live).map((s) => [s.sid, s]));

    if (body.slides.length < TLDR_MIN_SLIDES) {
      throw new ApiError(
        'DECK_INVALID',
        422,
        'A deck needs at least one line — use “Clear deck” to remove it.',
        { sids: [] } satisfies DeckInvalidDetails,
      );
    }
    const bySid = new Map(rendered.lines.map((s) => [s.sid, s]));
    const seen = new Set<string>();
    const bad: string[] = [];
    // SMA-49: image slides resolve their asset here (an image of this site), never from the client.
    const images = new Map<string, TldrSlide>();
    for (const slide of body.slides) {
      if (slide.source === 'image') {
        const asset = await findMediaAsset(ctx.siteId, slide.assetId, tx);
        const okAsset = asset && asset.kind === 'image' && asset.width && asset.height;
        if (!okAsset || slide.sid !== `img:${asset.id}` || seen.has(slide.sid)) bad.push(slide.sid);
        else {
          images.set(slide.sid, {
            sid: slide.sid,
            text: slide.text,
            source: 'image',
            image: { assetId: asset.id, key: asset.storageKey, alt: slide.alt, width: asset.width!, height: asset.height! },
          });
        }
      } else if (slide.source === 'live') {
        // a piece of the current HTML (its content copied in); a live slide already in the deck
        // whose piece has since left the HTML keeps its copied content
        const piece = piecesByRef.get(slide.ref);
        const kept = keptLive.get(slide.sid);
        if (slide.sid !== `live:${slide.ref}` || seen.has(slide.sid) || (!piece && !kept)) bad.push(slide.sid);
        else images.set(slide.sid, piece ? liveSlide(piece, slide.text) : { ...kept!, text: slide.text });
      } else if (!bySid.has(slide.sid) || seen.has(slide.sid)) bad.push(slide.sid);
      seen.add(slide.sid);
    }
    if (bad.length > 0) {
      throw new ApiError(
        'DECK_INVALID',
        422,
        `Some deck lines aren't sentences of the current version, images of this site or pieces of the HTML (or appear twice): ${bad.length} line${bad.length === 1 ? '' : 's'}.`,
        { sids: [...new Set(bad)] } satisfies DeckInvalidDetails,
      );
    }

    const payload: TldrPayload = {
      slides: body.slides.map(
        (s): TldrSlide => images.get(s.sid) ?? { sid: s.sid, text: bySid.get(s.sid)!.text, source: s.source === 'image' || s.source === 'live' ? 'writer' : s.source },
      ),
      generationId: existingDraft?.generationId ?? null,
    };
    await upsertFormatDraft(tx, ctx.siteId, id, TLDR, draftOf(ctx, payload, revision.id, revision.sentencesFingerprint));
  });
  return getTldrState(ctx.siteId, id);
}

export async function clearDeck(ctx: ActorContext, id: string): Promise<TldrStateDto> {
  await getDb().transaction(async (tx) => {
    const row = await lockArticle(tx, ctx.siteId, id);
    if (!row) throw notFound(id);
    await tx
      .update(articleFormat)
      .set(draftOf(ctx, null, null, null))
      .where(and(eq(articleFormat.siteId, ctx.siteId), eq(articleFormat.articleId, id), eq(articleFormat.kind, TLDR)));
  });
  return getTldrState(ctx.siteId, id);
}

// ---------------------------------------------------------------------------------------------
// TLDR state (GET …/tldr and every TLDR mutation's response)
// ---------------------------------------------------------------------------------------------

/** ai_generation.output of a succeeded Phase 8 run (spec/data.md). */
export interface RankOutput {
  scores: Array<{ index: number; sid: string; relevance: number }>;
  selected: string[];
  k: number;
  batches: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * sid → relevance from a generation's `output.scores`. Legacy (`{ picks: [{ index, sid, reason }] }`),
 * failed (`{ rawOutputs }`) and malformed outputs give an empty map; malformed entries are skipped.
 */
export function readScores(output: unknown): Map<string, number> {
  const scores = new Map<string, number>();
  const list = isRecord(output) ? output.scores : undefined;
  if (!Array.isArray(list)) return scores;
  for (const entry of list) {
    if (!isRecord(entry)) continue;
    const { sid, relevance } = entry;
    if (typeof sid !== 'string' || typeof relevance !== 'number' || !Number.isFinite(relevance) || relevance < 0 || relevance > 1) continue;
    if (!scores.has(sid)) scores.set(sid, relevance);
  }
  return scores;
}

/** The k selected sentences of a succeeded generation (document order); legacy picks get relevance null. */
function storedPicks(output: unknown): GenerationDto['picks'] {
  if (!isRecord(output)) return null;
  if (Array.isArray(output.selected) && Array.isArray(output.scores)) {
    const scores = readScores(output);
    const indexBySid = new Map<string, number>();
    for (const e of output.scores) if (isRecord(e) && typeof e.sid === 'string' && typeof e.index === 'number') indexBySid.set(e.sid, e.index);
    return output.selected
      .filter((sid): sid is string => typeof sid === 'string')
      .map((sid) => ({ index: indexBySid.get(sid) ?? -1, sid, relevance: scores.get(sid) ?? null }));
  }
  if (Array.isArray(output.picks)) {
    return output.picks
      .filter((p): p is { index: number; sid: string } => isRecord(p) && typeof p.sid === 'string' && typeof p.index === 'number')
      .map((p) => ({ index: p.index, sid: p.sid, relevance: null }));
  }
  return null;
}

function toGenerationDto(gen: AiGenerationRow, names: Map<string, string>, now: Date = new Date()): GenerationDto {
  const abandoned = gen.status === 'running' && !isGenerationActive(gen, now);
  return {
    id: gen.id,
    status: abandoned ? 'failed' : gen.status,
    model: gen.model,
    promptVersion: gen.promptVersion,
    requestedBy: names.get(gen.requestedBy) ?? UNKNOWN_USER,
    startedAt: gen.startedAt.toISOString(),
    finishedAt: iso(gen.finishedAt),
    latencyMs: gen.latencyMs,
    attempts: gen.attempts,
    sentenceCount: gen.sentenceCount,
    promptTokens: gen.promptTokens,
    completionTokens: gen.completionTokens,
    totalTokens: gen.totalTokens,
    costUsd: gen.costUsd === null ? null : Number(gen.costUsd),
    picks: gen.status === 'succeeded' ? storedPicks(gen.output) : null,
    errorCode: abandoned ? ABANDONED_CODE : gen.errorCode,
    errorMessage: abandoned ? ABANDONED_MESSAGE : gen.errorMessage,
  };
}

function toSentenceDtos(rendered: RenderedArticle, relevance: Map<string, number>): SentenceDto[] {
  const headingByPid = new Map(rendered.paragraphs.map((p) => [p.pid, p.headingPath]));
  return rendered.lines.map((s) => ({
    sid: s.sid,
    index: s.index,
    pid: s.pid,
    text: s.text,
    words: s.words,
    headingPath: headingByPid.get(s.pid) ?? [],
    relevance: relevance.get(s.sid) ?? null,
  }));
}

async function buildTldrState(siteId: string, row: ArticleRow, now: Date = new Date(), db: Executor = getDb()): Promise<TldrStateDto> {
  const revision = await requireCurrentRevision(siteId, row, db);
  await healStaleDeck(siteId, row.id, revision);
  const [source, formatRow, gen, scored] = await Promise.all([
    tldrSource(siteId, row.id, revision, db),
    findFormatRow(siteId, row.id, TLDR, db),
    latestGeneration(siteId, row.id, TLDR, db),
    latestSucceededGeneration(siteId, row.id, TLDR, db),
  ]);
  // Relevance by sid from the latest SUCCEEDED generation (a later failed/running one keeps the scores).
  const rendered = source.rendered;
  const pieceRefs = new Set(source.pieces.map((p) => p.ref));
  const relevance = readScores(scored?.output);
  const names = await userNames(siteId, [formatRow?.draftUpdatedBy, gen?.requestedBy], db);

  const draftPayload = readTldrPayload(formatRow?.draftPayload);
  let draft: TldrStateDto['draft'] = null;
  if (formatRow && draftPayload) {
    // SMA-52: slides follow their text — a slide whose sentence got a new id (or moved) still shows,
    // attached to the sentence it now is; only a slide whose text is gone is flagged missing.
    const attached = reconcileSlides(draftPayload.slides, rendered.lines);
    const missing = new Set(attached.missing);
    draft = {
      slides: attached.slides.map(
        (s): DeckSlideDto => ({
          sid: s.sid,
          text: s.text,
          source: s.source,
          relevance: relevance.get(s.sid) ?? null,
          // a live slide whose piece has left the HTML still shows (its content is copied); flagged
          missing: missing.has(s.sid) || (s.live !== undefined && !pieceRefs.has(s.live.ref)),
          ...(s.image ? { image: toImageDto(s.image) } : {}),
          ...(s.live ? { live: s.live } : {}),
        }),
      ),
      revisionId: formatRow.draftRevisionId ?? revision.id,
      updatedAt: (formatRow.draftUpdatedAt ?? formatRow.updatedAt).toISOString(),
      updatedBy: (formatRow.draftUpdatedBy && names.get(formatRow.draftUpdatedBy)) || UNKNOWN_USER,
    };
  }

  const publishedPayload = readTldrPayload(formatRow?.publishedPayload);
  const published: TldrStateDto['published'] =
    formatRow && publishedPayload && formatRow.publishedAt
      ? {
          slides: publishedPayload.slides.map((s) => ({
            text: s.text,
            ...(s.image ? { image: { url: mediaUrl(s.image.key), alt: s.image.alt } } : {}),
            ...(s.live ? { live: { html: s.live.html, label: s.live.label } } : {}),
          })),
          publishedAt: formatRow.publishedAt.toISOString(),
        }
      : null;

  return {
    status: tldrAdapter.computeStatus({ row: formatRow, currentRevision: revision, latestGeneration: gen, now }),
    bounds: rendered.sentences.length === 0 ? null : computeBounds(rendered.sentences),
    sentences: toSentenceDtos(rendered, relevance),
    eligibleCount: rendered.sentences.length,
    draft,
    published,
    latestGeneration: gen ? toGenerationDto(gen, names, now) : null,
    articleImages: (await loadArticleImageAssets(siteId, revision.bodyMd)).map((a) => toImageDto({ ...a, alt: '' })),
    pieces: source.pieces.map((p) => ({ ref: p.ref, kind: p.kind, label: p.label, html: p.html })),
    fromHtml: source.fromHtml,
    aiAvailable: await isAiConfigured(siteId),
  };
}
