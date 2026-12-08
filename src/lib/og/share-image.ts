// SMA-149: the article's share image — rules shared by the editor and the API. Pure + isomorphic.
//
// The share image is drawn inside the link-preview card (src/server/og/card.tsx). The card renderer
// (Satori/resvg) draws PNG, JPEG and GIF (first frame) but silently drops WebP, so only those three
// are accepted.

export const SHARE_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif'] as const;

export const SHARE_IMAGE_TYPES_LABEL = 'PNG, JPEG or GIF';

export function isShareImageType(mime: string): boolean {
  return (SHARE_IMAGE_TYPES as readonly string[]).includes(mime);
}

const MEDIA_IMAGE_RE = /!\[[^\]]*\]\((\/media\/[^\s)"]+)/g;

/** Every distinct `/media/…` image address in a Markdown body, in order of appearance. */
export function mediaImagesIn(bodyMd: string): string[] {
  const out: string[] = [];
  for (const m of bodyMd.matchAll(MEDIA_IMAGE_RE)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

/** A `/media/…` address whose extension is a share-image type (the editor's picker filter). */
export function isShareImageUrl(url: string): boolean {
  return /^\/media\/[^?#]+\.(png|jpe?g|gif)$/i.test(url);
}
