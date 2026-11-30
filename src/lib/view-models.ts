// Reader view models (spec/architecture.md §3 "View-model contract"). Rendered by the reader
// components, produced by src/server/public. Pure + isomorphic.

import type { Block } from '@/lib/content/types';
import type { PlainMode } from '@/lib/opens-in';

export interface SiteViewModel {
  wordmark: string;
  tagline: string;
  publisherName: string;
  contactEmail: string;
  aboutStrap: string;
  aboutStand: string;
  aboutBodyParagraphs: string[];
  socialXUrl: string | null;
  socialLinkedinUrl: string | null;
  /** Phase 7: the consent line under the footer form (recorded on every signup). */
  newsletterConsentText: string;
  topics: string[];
  /** SMA-64: the (topic, sub-topic) pairs the published articles carry — listed under their topic in the footer. */
  subtopics: Array<{ topic: string; subtopic: string }>;
  year: number;
}

export interface DeckViewModel {
  slides: Array<{ text: string; image?: { url: string; alt: string }; live?: { html: string; label: string } }>;
  shareUrl: string; // absolute …/p/<slug>/tldr
}

/** The published Listen (spec/architecture.md §3): the recording + its resolved paragraph marks. */
export interface ListenViewModel {
  audioUrl: string; // '/media/' + key (same-origin)
  mimeType: 'audio/mpeg' | 'audio/mp4';
  durationMs: number;
  marks: Array<{ pid: string; tMs: number }>; // resolveMarks over the published revision's paragraphs (one per paragraph), computed per request
  timing: 'synced' | 'estimated'; // stored marks covering the text → 'synced'; else estimated from word counts
  shareUrl: string; // absolute …/p/<slug>/listen
}

/** SMA-91: the published HTML mode — rebuilt, validated blog0 HTML with the initial values applied. */
export interface HtmlViewModel {
  title: string;
  /** Inner HTML for a `.b0doc` container (safe: rebuilt from the validated tree, no author code). */
  content: string;
  shareUrl: string; // absolute …/p/<slug>/html
}

export interface ArticleViewModel {
  slug: string;
  title: string;
  dek: string;
  topic: string;
  /** SMA-64: optional second level under the topic ('' when none). */
  subtopic: string;
  /** SMA-70: the writer marked the article AI-generated — readers see a label. */
  aiGenerated: boolean;
  bylineName: string;
  publishedLabel: string; // fmtDate(first_published_at, site tz) e.g. "8 Sep 2026"
  updatedLabel: string | null; // publication-record (Frozen — not scheduled): always null
  inProgress: boolean;
  /** SMA-49: a slideshow-only post — the page is its deck, no Read / Listen. */
  mediaOnly: boolean;
  /** What /p/<slug> opens (src/lib/opens-in.ts): the writer's pick when published, else HTML, TLDR, Read. */
  plainMode: PlainMode;
  blocks: Block[]; // from RenderedArticle
  times: { read: number; tldr: number | null; listen: number | null };
  deck: DeckViewModel | null; // published deck only
  listen: ListenViewModel | null; // published Listen only; null without one
  html: HtmlViewModel | null; // SMA-91: published HTML only; null without one
  correctionsHtml: string | null; // publication-record (Frozen — not scheduled): always null
  next: { slug: string; title: string } | null;
  articleUrl: string; // absolute
}

export interface PostCardViewModel {
  slug: string;
  title: string;
  dek: string;
  topic: string;
  subtopic: string;
  aiGenerated: boolean;
  publishedLabel: string;
  inProgress: boolean;
  mediaOnly?: boolean;
  /** `read`: estimated minutes of the Read body, null when the article has none (HTML-only, SMA-91). */
  times: { read: number | null; tldr: number | null; listen: number | null };
  /** SMA-91/SMA-95: the article has a published HTML mode. */
  hasHtml: boolean;
  /** What /p/<slug> opens (src/lib/opens-in.ts) — the card's Read link asks for Read when it isn't that. */
  plainMode: PlainMode;
}

// ---------------------------------------------------------------------------------------------
// Site record → chrome view model
// ---------------------------------------------------------------------------------------------

/** The site-record fields the chrome needs (a structural subset of the `site` row). */
export interface SiteRecordLike {
  wordmark: string;
  tagline: string;
  publisherName: string;
  contactEmail: string;
  aboutStrap: string;
  aboutStand: string;
  aboutBodyMd: string;
  socialXUrl: string | null;
  socialLinkedinUrl: string | null;
  newsletterConsentText: string;
}

export function siteViewModelFrom(site: SiteRecordLike, opts: { topics: string[]; subtopics?: Array<{ topic: string; subtopic: string }>; year: number }): SiteViewModel {
  return {
    wordmark: site.wordmark,
    tagline: site.tagline,
    publisherName: site.publisherName,
    contactEmail: site.contactEmail,
    aboutStrap: site.aboutStrap,
    aboutStand: site.aboutStand,
    aboutBodyParagraphs: site.aboutBodyMd
      .split(/\n\s*\n/)
      .map((p) => p.replace(/\s+/g, ' ').trim())
      .filter(Boolean),
    socialXUrl: site.socialXUrl || null,
    socialLinkedinUrl: site.socialLinkedinUrl || null,
    newsletterConsentText: site.newsletterConsentText,
    topics: opts.topics,
    subtopics: opts.subtopics ?? [],
    year: opts.year,
  };
}
