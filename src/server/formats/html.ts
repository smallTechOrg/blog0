import 'server-only';

import { readHtmlPayload, type HtmlPayload } from './payload';
import { publishDraft, type FormatAdapter } from './types';

// HTML adapter (SMA-91, spec/capabilities/html-mode.md). Status: missing (no draft) → ready (a
// valid file uploaded) → text_changed (the article's paragraphs changed since the upload). Like
// Listen, text_changed is a warning only: HTML never blocks publishing, and publishing copies the
// draft whatever its status. No generating / failed — nothing here calls the AI.

function samePayload(a: HtmlPayload | null, b: HtmlPayload | null): boolean {
  if (!a || !b) return !a && !b;
  return a.content === b.content;
}

export const htmlAdapter: FormatAdapter = {
  kind: 'html',

  computeStatus({ row, currentRevision }) {
    const draft = readHtmlPayload(row?.draftPayload);
    if (!draft) return 'missing';
    return draft.uploadFingerprint !== null && draft.uploadFingerprint !== currentRevision.paragraphsFingerprint ? 'text_changed' : 'ready';
  },

  isPublished: ({ article, row }) => article.status === 'published' && readHtmlPayload(row?.publishedPayload) !== null,

  hasUnpublishedChanges({ article, row }) {
    if (article.status !== 'published') return false;
    return !samePayload(readHtmlPayload(row?.draftPayload), readHtmlPayload(row?.publishedPayload));
  },

  /** HTML never blocks publishing. */
  validateForPublish: () => ({ ok: true }),

  publish(tx, { row, revision, now }) {
    const draft = readHtmlPayload(row?.draftPayload);
    return publishDraft(tx, row, draft, { revisionId: revision.id, fingerprint: draft?.uploadFingerprint ?? null, now });
  },
};
