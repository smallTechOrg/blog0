// Every API DTO (spec/api.md), one file grouped by domain section. Pure + isomorphic: imported by
// route handlers, services and admin/reader client components.

import type { Block } from '@/lib/content/types';
import type { FormatKind, FormatStatus } from '@/lib/formats/registry';
import type { ListenTiming } from '@/lib/listen/estimate';
import type { OpensIn } from '@/lib/opens-in';
import type { MarkIssueCode } from '@/lib/listen/marks';

export type { FormatKind, FormatStatus, ListenTiming, MarkIssueCode };

// ---------------------------------------------------------------------------------------------
// Shared: users, health
// ---------------------------------------------------------------------------------------------

export interface UserDto { id: string; email: string; displayName: string }

/** GET /api/health → data. DB down → 503 DB_UNAVAILABLE. */
export interface HealthDto {
  status: 'ok'; db: 'ok'; dbLatencyMs: number; version: string; uptimeSec: number;
  dbEngine: 'postgres';
}

/** GET /api/health/live → data. Always 200 while the process serves; never touches the DB. */
export interface HealthLiveDto { status: 'live'; version: string; uptimeSec: number; shuttingDown: boolean }

/** GET /api/health/ready → data. Not ready → 503 NOT_READY with `NotReadyDetails`. */
export interface HealthReadyDto {
  status: 'ready'; db: 'ok'; dbLatencyMs: number; dbEngine: 'postgres';
  migrations: { applied: number; pending: 0; latest: string | null };
  version: string;
}

/** `error.details` of a 503 NOT_READY from /api/health/ready. */
export interface NotReadyDetails {
  reason: 'SHUTTING_DOWN' | 'DB_UNAVAILABLE' | 'MIGRATIONS_PENDING';
  pending?: string[];
}

/** POST /api/auth/login */
export interface LoginRequest { email: string; password: string }
export interface LoginResponse { user: UserDto }
/** POST /api/auth/logout */
export interface LogoutResponse { signedOut: true }
/** GET /api/auth/me */
export interface MeResponse { user: UserDto }

// ---------------------------------------------------------------------------------------------
// Articles
// ---------------------------------------------------------------------------------------------

export type ArticleStatus = 'draft' | 'submitted' | 'approved' | 'published';

export interface FormatChipDto { kind: FormatKind; status: FormatStatus; published: boolean; hasUnpublishedChanges: boolean }
export interface ArticleListItemDto {
  id: string; slug: string; title: string; topic: string; status: ArticleStatus;
  formats: FormatChipDto[];                     // always all registered kinds, in registry order
  hasUnpublishedChanges: boolean;               // current_revision_id !== published_revision_id (when published)
  updatedAt: string; updatedBy: string;        // display name of the last revision author
  firstPublishedAt: string | null;
}
export interface RevisionRefDto { id: string; number: number; createdAt: string; createdBy: string }
export interface ArticleDetailDto {
  id: string; slug: string; slugLocked: boolean; status: ArticleStatus;
  topic: string; subtopic: string; aiGenerated: boolean; opensIn: OpensIn; bylineName: string; isFeatured: boolean; featuredRank: number | null; inProgress: boolean; mediaOnly: boolean;
  shareImage: string | null;                     // SMA-149: the share image's /media/<key> address, or null
  firstPublishedAt: string | null; lastPublishedAt: string | null;
  currentRevision: RevisionRefDto & { title: string; dek: string; bodyMd: string; wordCount: number; eligibleSentenceCount: number };
  publishedRevisionId: string | null;
  revisionCount: number;
  formats: FormatChipDto[];
  topics: string[];                              // existing topics in the site, for the datalist
  subtopics: string[];                           // existing sub-topics in the site, for the datalist (SMA-64)
  publicUrl: string | null;                      // absolute, when published
}
export interface PreviewResultDto {
  blocks: Array<{ kind: 'html'; html: string }>;
  warnings: Array<{ code: string; message: string; line?: number }>;
  stats: { words: number; readMinutes: number };
  sentenceCount: number;                         // eligible
}

/** POST /api/admin/preview (bodyMd <= 200 000 chars) */
export interface PreviewRequest { title: string; dek: string; bodyMd: string }
export type PreviewResponse = PreviewResultDto;

/** GET /api/admin/articles — newest updatedAt first */
export interface ArticleListResponse { articles: ArticleListItemDto[] }

/** POST /api/admin/articles → 201; GET /api/admin/articles/:id */
export interface CreateArticleRequest { title: string; dek?: string; topic?: string; subtopic?: string; bodyMd?: string }
export interface ArticleResponse { article: ArticleDetailDto }
export type CreateArticleResponse = ArticleResponse;
export type GetArticleResponse = ArticleResponse;

/** PATCH /api/admin/articles/:id */
export interface UpdateArticleRequest {
  baseRevisionId: string;
  title?: string; dek?: string; bodyMd?: string; topic?: string; subtopic?: string; aiGenerated?: boolean; opensIn?: OpensIn; slug?: string;
  shareImage?: string;                           // SMA-149: a /media/<key> image address (PNG, JPEG or GIF); '' clears it
  isFeatured?: boolean; featuredRank?: number | null; inProgress?: boolean; mediaOnly?: boolean;
}
export interface UpdateArticleResponse { article: ArticleDetailDto; revisionCreated: boolean }

/** DELETE /api/admin/articles/:id */
export interface DeleteArticleResponse { deleted: true }

/** POST /api/admin/articles/:id/publish and …/unpublish */
export interface PublishRequest { revisionId: string }
export type PublishResponse = ArticleResponse;
export type UnpublishResponse = ArticleResponse;
/** 422 PUBLISH_BLOCKED → error.details. Listen never blocks publishing. */
export type PublishBlockedReasonCode = 'TITLE_REQUIRED' | 'TOPIC_REQUIRED' | 'BODY_REQUIRED' | 'DECK_REQUIRED' | 'TLDR_DECK_STALE';
/** `sids` for TLDR_DECK_STALE. */
export interface PublishBlockedReason { code: PublishBlockedReasonCode; message: string; sids?: string[] }
export interface PublishBlockedDetails { reasons: PublishBlockedReason[] }

// ---------------------------------------------------------------------------------------------
// TLDR
// ---------------------------------------------------------------------------------------------

// Phase 8: `reason` is gone from every TLDR DTO; `relevance` (the AI's score in [0,1], or null when the sentence
// has no score in the article's latest succeeded generation — never scored, changed since, or a pre-Phase-8 generation)
// takes its place. Source of every relevance value: spec/architecture.md §3 "Relevance in the editor".
export interface SentenceDto { sid: string; index: number; pid: string; text: string; words: number; headingPath: string[]; relevance: number | null }
/** SMA-49: a hand-placed image slide (`source: 'image'`, `sid: 'img:<assetId>'`, `text` = optional caption). */
export interface DeckImageDto { assetId: string; key: string; url: string; alt: string; width: number; height: number }
/** A live piece of the article's HTML explainer (TLDR live slides): `html` renders inside a `.b0doc`. */
export interface DeckLiveDto { ref: string; kind: 'chart' | 'hotspots' | 'compare' | 'quiz' | 'figure'; label: string; html: string }
export interface DeckSlideDto { sid: string; text: string; source: 'jev' | 'writer' | 'image' | 'live'; relevance: number | null; missing: boolean; image?: DeckImageDto; live?: DeckLiveDto } // missing = sid/text no longer in current revision (a live slide: its piece is gone from the HTML)
export interface GenerationDto {
  id: string; status: 'running' | 'succeeded' | 'failed'; model: string; promptVersion: string;
  requestedBy: string; startedAt: string; finishedAt: string | null; latencyMs: number | null;
  attempts: number;                              // decisions requests sent (1 unless the article was batched)
  sentenceCount: number;                         // sentences sent to the AI (= scored on success)
  promptTokens: number | null; completionTokens: number | null; totalTokens: number | null; costUsd: number | null;   // input / output / sum
  picks: Array<{ index: number; sid: string; relevance: number | null }> | null;   // the k selected sentences, document order; null unless succeeded
                                                                                    // (legacy generations: their picks with relevance null)
  errorCode: string | null; errorMessage: string | null;
}
export interface TldrStateDto {
  status: FormatStatus;
  bounds: { min: number; max: number; target: number } | null;   // null when 0 eligible sentences
  sentences: SentenceDto[];                                       // current revision, EVERY sentence (SMA-35), DOCUMENT order (the client sorts by relevance)
  eligibleCount: number;                                          // how many of them the AI ranks (≥ 5 words)
  draft: { slides: DeckSlideDto[]; revisionId: string; updatedAt: string; updatedBy: string } | null;
  published: { slides: Array<{ text: string; image?: { url: string; alt: string }; live?: { html: string; label: string } }>; publishedAt: string } | null;
  latestGeneration: GenerationDto | null;
  /** The live pieces of the article's HTML draft (document order) — the editor offers them as live slides. */
  pieces: DeckLiveDto[];
  /** The deck's text comes from the HTML's text version (an HTML-only article). */
  fromHtml: boolean;
  /** SMA-53: the images the article already shows (current revision, document order) — the editor offers them for the deck. */
  articleImages: DeckImageDto[];
  /** False when no AI provider is set up (Admin → Site → AI provider): Generate is disabled. */
  aiAvailable: boolean;
}

/** GET /api/admin/articles/:id/tldr */
export type GetTldrResponse = TldrStateDto;

/** POST /api/admin/articles/:id/tldr/generate (revisionId must be current) */
export interface GenerateTldrRequest { revisionId: string }
export interface GenerateTldrResponse { tldr: TldrStateDto; generation: GenerationDto }
/** On a failed generation the failed GenerationDto is in error.details.generation. */
export interface GenerateTldrErrorDetails { generation: GenerationDto }

/**
 * PUT /api/admin/articles/:id/tldr (at least 1 slide, no upper limit; text resolved server-side from sid).
 * A legacy `reason` key is stripped, not refused; relevance is never accepted from the client.
 */
export interface SaveDeckRequest {
  revisionId: string;
  slides: Array<
    | { sid: string; source: 'jev' | 'writer' }
    /** An image slide: the asset (an image of this site), a caption (≤ 200, may be empty) and alt text. */
    | { sid: string; source: 'image'; assetId: string; text: string; alt: string }
    /** A live slide: a piece of the HTML (`sid` = `live:<ref>`) with an optional caption (≤ 200). */
    | { sid: string; source: 'live'; ref: string; text: string }
  >;
}
export interface TldrResponse { tldr: TldrStateDto }
export type SaveDeckResponse = TldrResponse;
/** DELETE /api/admin/articles/:id/tldr (draft cleared; published deck untouched) */
export type ClearDeckResponse = TldrResponse;

/** 422 DECK_INVALID → error.details */
export interface DeckInvalidDetails { sids: string[] }

// ---------------------------------------------------------------------------------------------
// Listen
// ---------------------------------------------------------------------------------------------

/**
 * missing = no draft audio; ready = audio uploaded and the paragraph text unchanged since;
 * text_changed = the current paragraphs fingerprint ≠ the draft's uploadFingerprint (warning only).
 */
export type ListenStatus = Extract<FormatStatus, 'missing' | 'ready' | 'text_changed'>;
export type AudioMime = 'audio/mpeg' | 'audio/mp4';

/** One paragraph start: integer ms into the recording. */
export interface ListenMarkDto { pid: string; tMs: number }

export interface ListenParagraphDto { pid: string; index: number; text: string; kind: 'p' | 'li' | 'quote'; headingPath: string[] }

export interface ListenAudioDto {
  assetId: string; key: string;
  url: string;                                   // '/media/' + key (same-origin, relative)
  mimeType: AudioMime; bytes: number; durationMs: number;
  originalFilename: string; uploadedAt: string;
  uploadedBy: string;                            // display name
}

export interface ListenStateDto {
  status: ListenStatus;
  /** The current revision the paragraphs come from. */
  revisionId: string;
  /** Current revision, document order (all of them). */
  paragraphs: ListenParagraphDto[];
  /** Draft recording. */
  audio: ListenAudioDto | null;
  /** STORED draft marks (aligner / legacy tap data; [] normally) — not what readers get. */
  marks: ListenMarkDto[];
  /** What readers would get over the CURRENT text (resolveMarks); null without audio. */
  timing: ListenTiming | null;
  /** Paragraphs fingerprint at upload (legacy rows: syncFingerprint). */
  uploadFingerprint: string | null;
  /** === (status === 'text_changed'). */
  textChangedSinceUpload: boolean;
  /** Set by PUT …/listen only. */
  syncFingerprint: string | null;
  syncedAt: string | null;
  syncedBy: string | null;
  /** sameAudioAsDraft: published audio.key === draft audio.key. */
  published: { durationMs: number; publishedAt: string; sameAudioAsDraft: boolean } | null;
  limits: { maxAudioMb: number; maxAudioMinutes: number };
}

/** PUT /api/admin/articles/:id/listen (revisionId must be current). Aligner-facing — no admin UI caller. */
export interface ListenSaveRequest { revisionId: string; marks: ListenMarkDto[] }
/** PUT …/listen, POST …/audio, DELETE …/audio → data. */
export interface ListenResponse { listen: ListenStateDto }
/** GET …/listen → data. */
export type GetListenResponse = ListenStateDto;

/** 422 MARKS_INVALID → error.details (every reason listed). */
export interface MarksInvalidDetails {
  reasons: Array<{ code: MarkIssueCode; pid?: string; index?: number }>;
}

// ---------------------------------------------------------------------------------------------
// HTML (SMA-91, spec/capabilities/html-mode.md): one uploaded blog0 HTML v1 file per article.
// ---------------------------------------------------------------------------------------------

/** missing = no draft; text_changed = paragraphs changed since the upload (warning only, never blocks publishing). */
export type HtmlStatus = Extract<FormatStatus, 'missing' | 'ready' | 'text_changed'>;

/** One validator finding (spec/b0html/format-v1.md §12). `line`/`column` are 1-based positions in the uploaded file. */
export interface B0IssueDto {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  line: number | null;
  column: number | null;
  path: string;
}

export interface HtmlDraftDto {
  title: string;
  /** The rebuilt content with the initial values applied — exactly what readers get (render inside `.b0doc`). */
  content: string;
  warnings: B0IssueDto[];
  stats: { elements: number; values: number; components: Record<string, number> };
  filename: string;
  bytes: number;
  imageCount: number;
  /** The text version made from the HTML: what search, RSS and newsletters use (never a Read mode). */
  text: { markdown: string; words: number };
  uploadedAt: string;
  uploadedBy: string;                            // display name
}

export interface HtmlStateDto {
  status: HtmlStatus;
  draft: HtmlDraftDto | null;
  /** sameAsDraft: the published content is byte-identical to the draft's. */
  published: { publishedAt: string; sameAsDraft: boolean } | null;
  limits: { maxFileMb: number; maxImageMb: number };
  /** Public author kit: the prompt for the writer's own AI, the starter file, the runtime line. */
  kit: { promptUrl: string; starterUrl: string; runtimeUrl: string; checkerVersion: string };
}

/** GET/POST/DELETE /api/admin/articles/:id/html */
export interface HtmlResponse { html: HtmlStateDto }
/** 422 B0_INVALID → error.details. Nothing was stored. */
export interface HtmlInvalidDetails { errors: B0IssueDto[]; warnings: B0IssueDto[] }

// ---------------------------------------------------------------------------------------------
// Media
// ---------------------------------------------------------------------------------------------

export type ImageMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';

/** POST /api/admin/uploads/images → 201 data. */
export interface ImageUploadResponse {
  asset: { id: string; key: string; url: string; mimeType: ImageMime; bytes: number; width: number; height: number };
  /** '![alt](/media/<key>)' or '![alt](/media/<key> "caption")'. */
  markdown: string;
}

// ---------------------------------------------------------------------------------------------
// Public (reader)
// ---------------------------------------------------------------------------------------------

/** GET /api/public/articles/:slug/tldr — published only, else 404. */
export interface PublicTldrDto {
  slug: string; title: string; topic: string; dek: string; meta: string;
  slides: Array<{ text: string; image?: { url: string; alt: string }; live?: { html: string; label: string } }>;
  times: { read: number; tldr: number; listen: number | null };
  shareUrl: string;
}

/** GET /api/public/articles/:slug/listen — published only, else 404. */
export interface PublicListenDto {
  slug: string; title: string; topic: string; dek: string;
  /** "<date> · <read> min read" as the deck's. */
  meta: string;
  audio: { url: string; mimeType: AudioMime; durationMs: number };
  /** resolveMarks(published stored marks, published revision's paragraphs, durationMs) — per request. */
  marks: ListenMarkDto[];
  timing: ListenTiming;
  bylineName: string;
  times: { read: number; tldr: number | null; listen: number };
  /** Absolute …/p/<slug>/listen. */
  shareUrl: string;
  /** The published body (the same `.prose` blocks as the article page), so Listen from a card shows
   *  the same text view as Listen on the article page. */
  blocks: Block[];
}

// ---------------------------------------------------------------------------------------------
// Media library (images)
// ---------------------------------------------------------------------------------------------

/** An article whose current or published Markdown shows an image. */
export interface MediaUsageDto { articleId: string; slug: string; title: string; status: 'draft' | 'published' }
/** One uploaded image in the library. `url` is the `/media/<key>` address the Markdown uses. */
export interface MediaLibraryItemDto {
  id: string; key: string; url: string; filename: string; mimeType: string; bytes: number;
  width: number | null; height: number | null;
  /** ISO time of the first upload. */
  createdAt: string; uploadedBy: string;
  /** Articles whose current or published revision references the image (newest-edited first). */
  usedIn: MediaUsageDto[];
}
/** GET /api/admin/media → data (images only, newest first). */
export interface MediaLibraryResponse { items: MediaLibraryItemDto[] }
/** POST /api/admin/media/:id/replace → data. The same `url` now serves the new file. */
export interface MediaReplaceResponse { item: MediaLibraryItemDto }

// ---------------------------------------------------------------------------------------------
// Site settings
// ---------------------------------------------------------------------------------------------

/** The admin-editable part of the site record (wordmark, slug, timezone are not editable here). */
export interface SiteSettingsDto {
  tagline: string; contactEmail: string; aboutStrap: string; aboutStand: string; aboutBodyMd: string;
  socialXUrl: string | null; socialLinkedinUrl: string | null;
  /** Fix pass: body of the public /privacy page (blank-line separated paragraphs; a draft the owner must review). */
  privacyText: string;
  /** Fix pass: printed in every issue footer and confirmation email when non-empty (empty = none; sending warns). */
  newsletterPostalAddress: string;
  /** Phase 7: read-only here — edited via PATCH /api/admin/newsletter/settings. */
  newsletter: NewsletterSettingsDto;
}
/** GET / PATCH /api/admin/site → data. */
export interface SiteSettingsResponse { site: SiteSettingsDto }

// ---------------------------------------------------------------------------------------------
// AI provider (SMA-44): Admin → Site → AI provider. The key never leaves the server.
// ---------------------------------------------------------------------------------------------

export interface AiProviderStatusDto {
  /** The latest call failed (and nothing has succeeded since). */
  failing: boolean;
  lastOkAt: string | null;
  lastErrorAt: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
}

/** GET/PUT /api/admin/ai */
export interface AiProviderDto {
  /**
   * true = router0, set by the server (BLOG0_LLM_*; the key is the blog0-router0-api-key secret): the card
   * is read-only. false = tests/dev only (BLOG0_AI_SITE_PROVIDER=1): the provider saved in this card.
   */
  managed: boolean;
  /** Endpoint, model and a readable key are all set: AI features run. */
  configured: boolean;
  /** OpenAI-compatible base URL, e.g. https://api.router0.smalltech.in/v1 ('' when unset). */
  baseUrl: string;
  model: string;
  keySet: boolean;
  /** Last 4 characters of the saved key. */
  keyHint: string | null;
  /** A key is stored but can't be decrypted (the server secret changed): enter it again. */
  keyUnreadable: boolean;
  status: AiProviderStatusDto;
}
export interface AiProviderResponse { ai: AiProviderDto }
/** PUT /api/admin/ai — apiKey omitted keeps the saved key; null removes it. */
export interface SaveAiProviderRequest { baseUrl: string; model: string; apiKey?: string | null }
/** POST /api/admin/ai/test — any field omitted falls back to the saved value. */
export interface TestAiProviderRequest { baseUrl?: string; model?: string; apiKey?: string }
// ---------------------------------------------------------------------------------------------
// Writing assistant (SMA-43): comments on a draft while it is written. Never stored.
// ---------------------------------------------------------------------------------------------

export const ASSISTANT_COMMENT_KINDS = ['accuracy', 'missing', 'clarity', 'question', 'note'] as const;
export type AssistantCommentKind = (typeof ASSISTANT_COMMENT_KINDS)[number];
export const ASSISTANT_LIMITS = {
  prompt: 4000,
  title: 200,
  dek: 400,
  body: 200_000,
  /** The draft sent to the model is cut here (the head of the article). */
  sentBody: 48_000,
  changed: 8000,
  comments: 6,
  comment: 600,
  quote: 200,
} as const;
export interface AssistantComment {
  kind: AssistantCommentKind;
  /** A short quote of the draft the comment is about, or null. */
  quote: string | null;
  text: string;
}
/** POST /api/admin/assistant/review */
export interface AssistantReviewRequest {
  articleId?: string;
  title: string;
  dek: string;
  bodyMd: string;
  changed: string;
  trigger: 'sentence' | 'words' | 'manual';
}
export interface AssistantReviewResponse { comments: AssistantComment[]; model: string | null; latencyMs: number }
/** GET/PUT /api/admin/ai/assistant — the assistant's editable instructions. */
export interface AssistantPromptDto { prompt: string; isDefault: boolean; defaultPrompt: string }
export interface AssistantPromptResponse { assistant: AssistantPromptDto }

export type AiProviderTestResult =
  | { ok: true; latencyMs: number; model: string; /** The model answered valid JSON as asked. */ jsonOk: boolean }
  | { ok: false; code: string; message: string };
/**
 * PATCH body: any subset of the editable fields (never `newsletter`). Texts are trimmed; required
 * texts must be non-blank; social URLs are http(s) or blank/null (blank clears it, and the footer
 * hides that icon). Unknown keys → 400.
 */
export type SiteSettingsPatch = Partial<Omit<SiteSettingsDto, 'newsletter'>>;

/** Max lengths, shared by the server schema and the admin form. */
export const SITE_SETTINGS_LIMITS = {
  tagline: 160,
  contactEmail: 254,
  aboutStrap: 120,
  aboutStand: 400,
  aboutBodyMd: 10_000,
  socialUrl: 500,
  privacyText: 8_000,
  newsletterPostalAddress: 300,
} as const;

// ---------------------------------------------------------------------------------------------
// Newsletter (Phase 7 — spec/api.md "Newsletter DTOs"; owned by slice S7.1, imported by S7.3/S7.4)
// ---------------------------------------------------------------------------------------------

export type SubscriberStatus = 'pending' | 'confirmed' | 'unsubscribed' | 'bounced' | 'legacy_unconfirmed';
export type SubscriberEventKind =
  | 'signup' | 'confirmation_sent' | 'confirmed' | 'resubscribed' | 'unsubscribed' | 'bounced'
  | 'legacy_confirmation_sent' | 'provider_synced' | 'provider_removed' | 'ip_pruned' | 'erased';
export type NewsletterSource = 'footer' | 'email_link' | 'one_click' | 'admin' | 'provider' | 'webhook' | 'migration' | 'system';
export type SuppressionReason = 'unsubscribed' | 'bounced' | 'complaint' | 'admin' | 'erased';

/** POST /api/newsletter — the same shape for a new, pending, confirmed or suppressed address (no enumeration). */
export interface NewsletterSubscribeRequest { email: string; name?: string; sourceUrl?: string; /** honeypot — must be empty */ website?: string; /** ms since the form rendered (bot check) */ fillMs?: number }
/** What happened to the confirmation email (Stage A): `recorded` = stub transport (nothing sent). */
export type NewsletterDelivery = 'sent' | 'recorded' | 'failed';
export interface NewsletterSubscribeResponse { subscribed: true; delivery: NewsletterDelivery }

/** POST /api/newsletter/confirm → data. */
export interface NewsletterConfirmRequest { token: string }
export interface NewsletterConfirmResponse { confirmed: true; alreadyConfirmed: boolean }
/** POST /api/newsletter/unsubscribe → data (JSON `{ token }` or RFC 8058 one-click with `?t=`). */
export interface NewsletterUnsubscribeRequest { token: string }
export interface NewsletterUnsubscribeResponse { unsubscribed: true; alreadyUnsubscribed: boolean }

/** GET /api/admin/subscribers rows (the CSV uses the same fields). */
export interface SubscriberDto {
  id: string; email: string; name: string | null; status: SubscriberStatus; source: string;
  createdAt: string; consentedAt: string | null; confirmedAt: string | null; unsubscribedAt: string | null;
  /** status === 'pending' && confirm_token_expires_at < now */
  pendingExpired: boolean;
  consentVersion: string | null; sourceUrl: string | null;
  providerSyncedAt: string | null;
  /** legacy: not yet sent; pending: under the 3-per-24 h cap */
  canSendConfirmation: boolean;
}
export interface SubscriberCounts { all: number; pending: number; confirmed: number; unsubscribed: number; bounced: number; legacy_unconfirmed: number }
export interface SubscriberListResponse { subscribers: SubscriberDto[]; total: number; counts: SubscriberCounts; now: string }

export interface SubscriberEventDto {
  id: string; kind: SubscriberEventKind; source: NewsletterSource; actor: string | null;
  ip: string | null; userAgent: string | null; details: Record<string, unknown>; createdAt: string;
}
export interface SuppressionDto { id: string; reason: SuppressionReason; source: NewsletterSource; details: Record<string, unknown>; createdAt: string }
export interface SubscriberMessageDto { id: string; kind: 'confirmation' | 'issue'; subject: string; transport: string; status: string; createdAt: string }
export interface SubscriberDetailDto extends SubscriberDto {
  signupIp: string | null; signupUserAgent: string | null; consentText: string | null;
  confirmedIp: string | null; confirmedUserAgent: string | null; confirmTokenExpiresAt: string | null;
  confirmationSentCount: number; legacyConfirmationSentAt: string | null; providerId: string | null; ipPrunedAt: string | null;
  /** oldest first */
  events: SubscriberEventDto[];
  /** for this email, oldest first */
  suppressions: SuppressionDto[];
  messages: SubscriberMessageDto[];
}
export interface SubscriberDetailResponse { subscriber: SubscriberDetailDto }

/** POST /api/admin/subscribers/:id/send-confirmation → data. */
export interface SendConfirmationResponse { subscriber: SubscriberDetailDto; sentTo: string; transport: 'smtp' | 'stub' }
/** POST /api/admin/subscribers/send-legacy-confirmations. */
export interface SendLegacyConfirmationsRequest { confirm: true }
export interface SendLegacyConfirmationsResponse { sent: number; skipped: number }
/**
 * POST /api/admin/subscribers/:id/erase (owner decision 2026-10-19, migration 0005): DELETES the subscriber and every
 * row holding its data, keeping only the hashed "never email" marker + a PII-free audit row (`erasureId`).
 * `confirmEmail` must equal the subscriber's address (case-insensitive) → 400 VALIDATION_FAILED otherwise;
 * unknown / already deleted → 404 NOT_FOUND; the database refusing → 500 ERASE_FAILED (nothing deleted).
 */
export interface SubscriberEraseRequest { confirmEmail: string }
/** Provider (Listmonk) copy: `deleted`, `not_found` (nothing there — done), `skipped` (stub sender), `failed` (blog0 is already erased; retried by the tick when the Listmonk id is known). */
export type ErasureProviderOutcome = 'deleted' | 'not_found' | 'skipped' | 'failed';
export interface SubscriberEraseResponse {
  deleted: true;
  erasureId: string;
  provider: ErasureProviderOutcome;
  /** Set when `provider === 'failed'`: why (no address in it). */
  providerError: string | null;
  /** `failed` with a known Listmonk id → `pnpm newsletter:tick` retries the delete. */
  providerRetry: boolean;
}
/** One honoured erasure request in the audit export — no address, no hash. */
export interface ErasureAuditDto {
  id: string; erasedAt: string; erasedBy: string | null; source: 'admin' | 'migration';
  providerOutcome: 'pending' | 'deleted' | 'not_found' | 'kept' | 'skipped' | 'failed';
  deleted: { subscribers: number; events: number; messages: number; suppressions: number };
}
/** POST /api/admin/subscribers/:id/unsubscribe. */
export interface AdminUnsubscribeRequest { note?: string }
export interface AdminUnsubscribeResponse { subscriber: SubscriberDetailDto }

/** GET /api/admin/subscribers?format=audit — the whole proof bundle. */
export interface NewsletterAuditBundle {
  format: 'blog0-newsletter-audit/1'; exportedAt: string; exportedBy: string; site: { slug: string; brandName: string };
  settings: NewsletterSettingsDto;
  subscribers: Array<Omit<SubscriberDetailDto, 'messages' | 'canSendConfirmation' | 'pendingExpired'>>;
  suppressions: Array<SuppressionDto & { email: string; subscriberId: string }>;
  /** 0005: proof that erasure requests were honoured (PII-free). */
  erasures: ErasureAuditDto[];
}

export type NewsletterMode = 'per_post' | 'digest' | 'manual';
export interface NewsletterSettingsDto {
  mode: NewsletterMode; autoSend: boolean; digestDays: number; digestPosts: number;
  consentText: string; consentVersion: string; modeSetAt: string | null;
}
/** PATCH /api/admin/newsletter/settings body — `modeSetAt` is server-set and rejected. */
export type NewsletterSettingsPatch = Partial<Omit<NewsletterSettingsDto, 'modeSetAt'>>;
export interface NewsletterStatusDto {
  sender: { kind: 'listmonk' | 'stub'; configured: boolean; listId: string | null; listName: string | null; lastSyncAt: string | null; healthy: boolean | null; message: string | null; trackingPublic: boolean };
  mail: { transport: 'smtp' | 'stub'; from: string | null };
  counts: SubscriberCounts;
  /** only in digest mode */
  digest: { lastIssueAt: string | null; newPostsSince: number; dueAt: string | null } | null;
}
export interface NewsletterSettingsResponse { settings: NewsletterSettingsDto; status: NewsletterStatusDto }
export const NEWSLETTER_SETTINGS_LIMITS = {
  consentText: 300,
  consentVersion: 20,
  digestDays: [1, 60],
  digestPosts: [1, 20],
  issueTitle: 150,
  issueIntroMd: 5_000,
  issuePosts: [1, 10],
} as const;

/** POST /api/admin/newsletter/sync. */
export interface NewsletterSyncRequest { confirm: true }
/** `suppressedFromProvider`: confirmed rows suppressed in blog0 because the provider holds a newer opt-out (never re-added). */
export interface NewsletterSyncResponse { synced: number; blocklisted: number; skipped: number; suppressedFromProvider: number; changed: number; errors: Array<{ email: string; message: string }> }

export type IssueStatus = 'draft' | 'sending' | 'sent' | 'failed';
export type IssueOrigin = NewsletterMode;
export type IssueEventKind =
  | 'created' | 'updated' | 'test_sent' | 'send_requested' | 'provider_created' | 'provider_started'
  | 'sent' | 'failed' | 'stats_fetched' | 'deleted';
export interface IssuePost {
  articleId: string; slug: string; title: string; dek: string; excerpt: string; topic: string; publishedLabel: string;
  readUrl: string; tldrUrl: string | null; listenUrl: string | null;
  /** SMA-153 (absent on issues snapshotted before it): the author's name, "AI-Crafted" / "Hand-Crafted",
   *  and the published formats, the default first, each with its address and detail ("3 min", "interactive"). */
  byline?: string; authorship?: string; formats?: IssuePostFormat[];
}
export interface IssuePostFormat { label: 'Read' | 'TLDR' | 'Listen' | 'HTML'; url: string; detail: string }
export interface IssueStatsDto {
  recipients: number; sent: number; delivered: number | null; opens: number | null; clicks: number | null;
  bounces: number | null; unsubscribes: number | null; fetchedAt: string;
}
export interface IssueListItemDto {
  id: string; number: number; status: IssueStatus; origin: IssueOrigin; title: string; postCount: number;
  recipientCount: number | null; createdAt: string; sentAt: string | null; lastError: string | null;
}
export interface IssueListResponse { issues: IssueListItemDto[]; total: number; confirmedCount: number }
export interface IssueEventDto { id: string; kind: IssueEventKind; actor: string | null; details: Record<string, unknown>; createdAt: string }
export interface IssueDetailDto extends IssueListItemDto {
  /** false when Listmonk's root URL is not publicly reachable (opens can't be counted); true for the stub. */
  trackingPublic: boolean;
  introMd: string; posts: IssuePost[]; providerCampaignId: string | null; stats: IssueStatsDto | null;
  createdBy: string | null; sentBy: string | null;
  /** oldest first */
  events: IssueEventDto[];
  /** status === 'draft' */
  editable: boolean;
  /** status === 'sending' with no progress for 10 min (crashed send): Try again is offered and allowed. */
  stuckSending: boolean;
  /** Fix pass: non-blocking warnings about the issue as it would go out (`postal_address_missing` = the site has no postal address). */
  warnings: IssueWarningCode[];
}
export type IssueWarningCode = 'postal_address_missing';
export interface IssueDetailResponse { issue: IssueDetailDto }
export interface IssueCreateRequest { title: string; introMd?: string; articleIds: string[] }
/** articleIds = new order / subset (manual + automatic drafts alike). */
export interface IssueUpdateRequest { title?: string; introMd?: string; articleIds?: string[] }
export interface IssuePreviewDto { subject: string; html: string; text: string; sampleRecipient: { email: string; consentLine: string }; warnings: IssueWarningCode[] }
export interface IssueSendRequest { confirm: true }
export interface IssueTestResponse { sentTo: string; transport: 'smtp' | 'stub'; messageId: string }
export interface IssueDeleteResponse { deleted: true }
/** 422 ISSUE_POSTS_INVALID → error.details. */
export interface IssuePostsInvalidDetails { articleIds: string[] }
export interface NewsletterWebhookRequest { event: 'unsubscribe' | 'bounce' | 'complaint'; email: string; reason?: string; occurredAt?: string; providerRef?: string }
export interface NewsletterWebhookResponse { accepted: boolean }
