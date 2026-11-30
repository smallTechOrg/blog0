import 'server-only';

import { z } from 'zod';

// Format payload shapes (spec/data.md → article_format), validated with zod on write and read.

export const TLDR_MIN_SLIDES = 1;

// Phase 8: slides carry no `reason` (Jev ranks; relevance lives only in ai_generation.output.scores).
// Legacy payloads whose slides have `reason: string | null` parse unchanged — zod strips the
// unknown key — so pre-Phase-8 decks still read, edit and publish. No migration.
// SMA-49: a slide may be a hand-placed image (`source: 'image'`). Its `sid` is `img:<assetId>`
// (not a sentence id), `text` is an optional caption ('' allowed) and `image` carries the asset.
const tldrImageSchema = z.object({
  assetId: z.string().uuid(),
  key: z.string().min(1).max(160),
  alt: z.string().max(200).default(''),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

// Live slide (TLDR live slides): one interactive piece of the article's HTML explainer
// (src/lib/b0html/pieces.ts), its rendered content COPIED in, so the published deck never depends on
// a later HTML upload. `sid` is `live:<ref>`, `text` an optional caption.
const tldrLiveSchema = z.object({
  ref: z.string().min(1).max(100),
  kind: z.enum(['chart', 'hotspots', 'compare', 'quiz', 'figure']),
  label: z.string().max(200),
  html: z.string(),
});

const tldrSlideSchema = z
  .object({
    sid: z.string().min(1),
    text: z.string(),
    source: z.enum(['jev', 'writer', 'image', 'live']),
    image: tldrImageSchema.optional(),
    live: tldrLiveSchema.optional(),
  })
  .refine((s) =>
    s.source === 'image'
      ? s.image !== undefined && s.live === undefined
      : s.source === 'live'
        ? s.live !== undefined && s.image === undefined
        : s.image === undefined && s.live === undefined && s.text.length > 0,
  );

const tldrPayloadSchema = z.object({
  slides: z.array(tldrSlideSchema).min(TLDR_MIN_SLIDES),
  generationId: z.string().uuid().nullable(),
});

export type TldrSlide = z.infer<typeof tldrSlideSchema>;
export type TldrImage = z.infer<typeof tldrImageSchema>;
export type TldrLive = z.infer<typeof tldrLiveSchema>;
export type TldrPayload = z.infer<typeof tldrPayloadSchema>;

/** Parses a stored payload; a corrupt/unknown payload reads as "no deck" (never crashes a page). */
export function readTldrPayload(value: unknown): TldrPayload | null {
  if (value === null || value === undefined) return null;
  const parsed = tldrPayloadSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

// ---------------------------------------------------------------------------------------------
// listen (spec/data.md → ListenPayload). A row exists from the first upload; draft null after
// Remove audio. `marks` are STORED marks written only by PUT …/listen (aligner; legacy tap data)
// — [] normally, cleared on every upload. `uploadFingerprint` = the paragraphs fingerprint at
// upload (drives `text_changed`); legacy rows parse with null and fall back to `syncFingerprint`
// (listenBaseline). Unknown keys (e.g. a future `sentenceMarks`) are stripped, not refused.
// ---------------------------------------------------------------------------------------------

const listenPayloadSchema = z.object({
  audio: z.object({
    assetId: z.string().uuid(),
    key: z.string().min(1).max(160),
    mimeType: z.enum(['audio/mpeg', 'audio/mp4']),
    bytes: z.number().int().nonnegative(),
    durationMs: z.number().int().nonnegative(),
  }),
  marks: z.array(z.object({ pid: z.string().min(1).max(64), tMs: z.number().int().nonnegative() })),
  syncFingerprint: z.string().min(1).nullable(),
  uploadFingerprint: z.string().nullable().optional().default(null),
});

export type ListenPayload = z.infer<typeof listenPayloadSchema>;

/** The fingerprint the `text_changed` warning compares against: uploadFingerprint, else (legacy) syncFingerprint. */
export function listenBaseline(payload: Pick<ListenPayload, 'uploadFingerprint' | 'syncFingerprint'>): string | null {
  return payload.uploadFingerprint ?? payload.syncFingerprint ?? null;
}

/** Parses a stored Listen payload; a corrupt/unknown payload reads as "no draft" (never crashes a page). */
export function readListenPayload(value: unknown): ListenPayload | null {
  if (value === null || value === undefined) return null;
  const parsed = listenPayloadSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

// ---------------------------------------------------------------------------------------------
// html (SMA-91, spec/capabilities/html-mode.md → Data). One validated blog0 HTML v1 upload. Both
// HTML strings were REBUILT from the validated tree (never the uploaded bytes): `source` is the
// clean b0-doc content (the desk's Download re-wraps it into a valid file), `content` is the same
// with every binding applied at the initial values (what readers get). `data:` images were moved
// into the media library, so both hold /media/ URLs only.
// ---------------------------------------------------------------------------------------------

const htmlIssueSchema = z.object({
  code: z.string().min(1).max(40),
  message: z.string().max(400),
  line: z.number().int().nullable(),
  path: z.string().max(300),
});

const htmlPayloadSchema = z.object({
  version: z.literal(1),
  validatorVersion: z.string().min(1).max(20),
  title: z.string().max(200),
  description: z.string().max(300).nullable(),
  source: z.string(),
  content: z.string(),
  filename: z.string().max(255),
  bytes: z.number().int().nonnegative(),
  imageAssetIds: z.array(z.string().uuid()),
  warnings: z.array(htmlIssueSchema),
  stats: z.object({ elements: z.number().int().nonnegative(), values: z.number().int().nonnegative(), components: z.record(z.string(), z.number().int()) }),
  uploadFingerprint: z.string().nullable(),
  /** The text version (src/lib/b0html/text.ts), made at upload; absent on payloads stored before it existed. */
  text: z.object({ markdown: z.string(), lead: z.string(), words: z.number().int().nonnegative() }).optional(),
  /** Live pieces for TLDR live slides (src/lib/b0html/pieces.ts); absent on older payloads. */
  pieces: z
    .array(
      z.object({
        ref: z.string().min(1).max(100),
        kind: z.enum(['chart', 'hotspots', 'compare', 'quiz', 'figure']),
        label: z.string().max(200),
        html: z.string(),
        after: z.string().max(300),
      }),
    )
    .optional(),
});

export type HtmlPayload = z.infer<typeof htmlPayloadSchema>;

/** Parses a stored HTML payload; a corrupt/unknown payload reads as "no draft" (never crashes a page). */
export function readHtmlPayload(value: unknown): HtmlPayload | null {
  if (value === null || value === undefined) return null;
  const parsed = htmlPayloadSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
