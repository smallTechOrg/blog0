import 'server-only';

import type { RenderedArticle } from '@/lib/content/types';

import { htmlPiecesOf, htmlTextOf } from '../b0html/text';
import { renderArticle, sha256Hex } from '../content';
import { getDb, type Executor } from '../db/client';
import type { RevisionRow } from '../db/schema';
import { readHtmlPayload, type HtmlPayload, type TldrSlide } from '../formats/payload';
import { findFormatRow } from './repo';
import { renderRevision } from './views';

// Where a TLDR deck's text comes from (TLDR live slides): the article body; or, for an article
// whose content is its HTML explainer (no body), the explainer's text version — rendered the same
// way a body is, so ranking, sentence ids and the editor work unchanged. Plus the explainer's live
// pieces, which the deck can show as live slides.

export type LivePiece = NonNullable<HtmlPayload['pieces']>[number];

export interface TldrSource {
  rendered: RenderedArticle;
  /** True when the sentences are the HTML's text version (no Read body). */
  fromHtml: boolean;
  /** The HTML draft's live pieces (the published HTML's when there is no draft), document order. */
  pieces: LivePiece[];
}

const textRenders = new Map<string, Promise<RenderedArticle>>();
const TEXT_RENDER_MAX = 50;

function renderText(title: string, dek: string, markdown: string): Promise<RenderedArticle> {
  const key = sha256Hex(`${title}\n${dek}\n${markdown}`);
  let hit = textRenders.get(key);
  if (!hit) {
    if (textRenders.size >= TEXT_RENDER_MAX) textRenders.delete(textRenders.keys().next().value!);
    hit = renderArticle({ title, dek, bodyMd: markdown });
    textRenders.set(key, hit);
  }
  return hit;
}

export async function tldrSource(
  siteId: string,
  articleId: string,
  revision: Pick<RevisionRow, 'id' | 'title' | 'dek' | 'bodyMd'>,
  db: Executor = getDb(),
): Promise<TldrSource> {
  const [body, htmlRow] = await Promise.all([renderRevision(revision), findFormatRow(siteId, articleId, 'html', db)]);
  const html = readHtmlPayload(htmlRow?.draftPayload) ?? readHtmlPayload(htmlRow?.publishedPayload);
  const pieces = html ? htmlPiecesOf(html) : [];
  if (body.lines.length > 0 || !html) return { rendered: body, fromHtml: false, pieces };
  const text = htmlTextOf(html).markdown;
  if (!text.trim()) return { rendered: body, fromHtml: false, pieces };
  return { rendered: await renderText(revision.title, revision.dek, text), fromHtml: true, pieces };
}

/** A piece as a deck slide; `caption` defaults to none (the piece's own label shows in the deck). */
export function liveSlide(piece: LivePiece, caption = ''): TldrSlide {
  return { sid: `live:${piece.ref}`, text: caption, source: 'live', live: { ref: piece.ref, kind: piece.kind, label: piece.label, html: piece.html } };
}

/** How many live slides a generated deck gets, at most. */
export const AUTO_LIVE_MAX = 4;
const KIND_RANK: Record<LivePiece['kind'], number> = { chart: 0, hotspots: 0, figure: 1, compare: 2, quiz: 3 };

/**
 * A generated deck with the explainer's pieces placed among its lines: each piece goes after the
 * last chosen line that comes before it in the article (found through the text just before the
 * piece). At most AUTO_LIVE_MAX pieces — charts and pictures first — kept in article order.
 */
export function withLivePieces(lines: TldrSlide[], allLines: ReadonlyArray<{ sid: string; text: string; index: number }>, pieces: readonly LivePiece[]): TldrSlide[] {
  if (pieces.length === 0) return lines;
  const chosen = pieces
    .map((p, order) => ({ p, order }))
    .sort((a, b) => KIND_RANK[a.p.kind] - KIND_RANK[b.p.kind] || a.order - b.order)
    .slice(0, AUTO_LIVE_MAX)
    .sort((a, b) => a.order - b.order)
    .map(({ p }) => p);
  const indexOf = new Map(allLines.map((l) => [l.sid, l.index]));
  // the article position of each piece: the last line found in the text just before it
  const anchor = (p: LivePiece) => {
    let at = -1;
    const after = p.after.replace(/\s+/g, ' ');
    for (const l of allLines) if (l.text.length > 3 && after.includes(l.text.replace(/\s+/g, ' '))) at = Math.max(at, l.index);
    return at;
  };
  const out: TldrSlide[] = [];
  const queue = chosen.map((p) => ({ p, at: anchor(p) }));
  for (const s of lines) {
    const here = indexOf.get(s.sid) ?? Number.MAX_SAFE_INTEGER;
    while (queue.length && queue[0].at < here) out.push(liveSlide(queue.shift()!.p));
    out.push(s);
  }
  for (const q of queue) out.push(liveSlide(q.p));
  return out;
}
