// SMA-149: what a link-preview card shows, and its address. Pure + isomorphic (unit-tested).
//
// Two cards, drawn by src/server/og/card.tsx and served by src/app/og/…:
//   - the site card (/og/site): the wordmark and tagline from Admin → Site — home, archive, about …
//   - the article card (/og/p/<slug>/<route>): title, byline, dek, topic chips, the formats (default first)
//     and, when the writer picked one, the share image beside them. A mode address (/read, /tldr,
//     /listen, /html) highlights that mode; the plain address highlights none.
// Every card address carries `?v=<version>`, a hash of everything drawn: a change (title, topic,
// tagline, a new share image …) gives a new address, so Slack / LinkedIn / X fetch the new image
// instead of their cached copy.

import { modeOrder, type PlainMode } from '../opens-in';

/** Bump when the card layout changes, so every card gets a new address. */
export const CARD_DESIGN = 3;

export const CARD_SIZE = { width: 1200, height: 630 } as const;

/** The article address a card is for: the plain /p/<slug> or one mode address. */
export type CardRoute = 'default' | 'read' | 'tldr' | 'listen' | 'html';

export const CARD_ROUTES: readonly CardRoute[] = ['default', 'read', 'tldr', 'listen', 'html'];

/** The path segment of the plain address's card (`/og/p/<slug>/article`). */
const PLAIN_SEGMENT = 'article';

export const MODE_LABEL: Record<PlainMode, string> = { read: 'Read', deck: 'TLDR', listen: 'Listen', html: 'HTML' };

const ROUTE_MODE: Record<Exclude<CardRoute, 'default'>, PlainMode> = { read: 'read', tldr: 'deck', listen: 'listen', html: 'html' };

export interface SiteCardInput {
  wordmark: string;
  tagline: string;
}

export interface ArticleCardInput {
  wordmark: string;
  title: string;
  /** The article's dek (the line under its title), or '' */
  dek: string;
  /** The author's name, or '' */
  byline: string;
  /** The topic and sub-topic chips ('' when unset). */
  topic: string;
  subtopic: string;
  /** The published formats, the default mode first: label ("Read") and detail ("3 min", "interactive"). */
  formats: Array<{ mode: PlainMode; label: string; detail: string }>;
  /** The label of the mode the shared address opens, or null (plain address / mode not published). */
  highlight: string | null;
  /** The share image (sha256 of its bytes, so a replaced image changes the version), or null. */
  image: { sha256: string } | null;
}

/** What the card needs to know about the article (a subset of ArticleViewModel). */
export interface CardArticle {
  title: string;
  dek: string;
  bylineName: string;
  topic: string;
  subtopic: string;
  mediaOnly: boolean;
  plainMode: PlainMode;
  blocks: readonly unknown[];
  deck: unknown;
  listen: unknown;
  html: unknown;
  times: { read: number | null; tldr: number | null; listen: number | null };
}

/** The modes the article has published (a slideshow-only post has no Read and no Listen). */
export function publishedModes(a: CardArticle): Record<PlainMode, boolean> {
  return {
    read: a.blocks.length > 0 && !a.mediaOnly,
    deck: a.deck != null,
    listen: a.listen != null && !a.mediaOnly,
    html: a.html != null,
  };
}

/** The mode a mode address shows when it is published; null for the plain address or a missing mode. */
export function sharedMode(a: CardArticle, route: CardRoute): PlainMode | null {
  if (route === 'default') return null;
  const mode = ROUTE_MODE[route];
  return publishedModes(a)[mode] ? mode : null;
}

export function articleCardInput(a: CardArticle, route: CardRoute, wordmark: string, image: { sha256: string } | null): ArticleCardInput {
  const has = publishedModes(a);
  const shared = sharedMode(a, route);
  return {
    wordmark,
    title: a.title,
    dek: a.dek.trim(),
    byline: a.bylineName.trim(),
    topic: a.topic.trim(),
    subtopic: a.subtopic.trim(),
    formats: modeOrder(a.plainMode)
      .filter((m) => has[m])
      .map((m) => ({ mode: m, label: MODE_LABEL[m], detail: modeDetail(m, a.times) })),
    highlight: shared ? MODE_LABEL[shared] : null,
    image,
  };
}

/** "3 min" for Read / TLDR / Listen, "interactive" for HTML (the site's cards say the same). */
function modeDetail(mode: PlainMode, times: CardArticle['times']): string {
  if (mode === 'html') return 'interactive';
  const min = mode === 'read' ? times.read : mode === 'deck' ? times.tldr : times.listen;
  return min != null ? `${min} min` : '';
}

/** FNV-1a (32-bit) of the JSON of what is drawn, base 36. */
export function cardVersion(input: SiteCardInput | ArticleCardInput): string {
  const text = JSON.stringify([CARD_DESIGN, input]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export function siteCardPath(input: SiteCardInput): string {
  return `/og/site?v=${cardVersion(input)}`;
}

export function articleCardPath(slug: string, route: CardRoute, input: ArticleCardInput): string {
  return `/og/p/${encodeURIComponent(slug)}/${route === 'default' ? PLAIN_SEGMENT : route}?v=${cardVersion(input)}`;
}

/** The route of a card path segment ('article' → the plain address); null for anything else. */
export function cardRouteOf(segment: string): CardRoute | null {
  if (segment === PLAIN_SEGMENT) return 'default';
  return (CARD_ROUTES as readonly string[]).includes(segment) && segment !== 'default' ? (segment as CardRoute) : null;
}

/** The image's description (og:image:alt). */
export function articleCardAlt(input: ArticleCardInput): string {
  const lead = input.highlight ? `${input.title} — ${input.highlight}` : input.title;
  return `${lead}. ${input.wordmark}${input.formats.length ? ': ' + input.formats.map((f) => f.label).join(', ') : ''}`;
}

export function siteCardAlt(input: SiteCardInput): string {
  return input.tagline.trim() ? `${input.wordmark} — ${input.tagline}` : input.wordmark;
}

// SMA-153: the email masthead — the logo mark and the wordmark in amber, on a transparent ground, drawn
// at twice the size it is shown at (EMAIL_MASTHEAD_SIZE / 2) so it is sharp on high-density screens.
// Mail clients can't use the site's fonts or an SVG, so the masthead is a PNG served from /og/email.

export const EMAIL_MASTHEAD_SIZE = { width: 480, height: 128 } as const;

export interface EmailMastheadInput {
  wordmark: string;
}

/** A hash of what the masthead draws (its own key, so it never equals a site card's version). */
export function emailMastheadVersion(input: EmailMastheadInput): string {
  return cardVersion({ wordmark: input.wordmark, tagline: '\u0000email-masthead' });
}

export function emailMastheadPath(input: EmailMastheadInput): string {
  return `/og/email?v=${emailMastheadVersion(input)}`;
}
