import 'server-only';

import { isShareImageType } from '@/lib/og/share-image';

import { log } from '../log';
import { getStorage } from '../storage';

// SMA-149: serving a share card. Cards are drawn on demand and kept in a small in-process cache
// keyed by address + version (link unfurlers fetch the same card many times). A request carrying
// the current `?v=` gets a year-long immutable cache (the address changes whenever the card does);
// any other request (no or an old `v`) gets the current card for five minutes.

const MAX_CACHED = 64;
const cache = new Map<string, { version: string; png: ArrayBuffer }>();

const IMMUTABLE = 'public, max-age=31536000, immutable';
const SHORT = 'public, max-age=300';

export async function cardResponse(request: Request, key: string, version: string, draw: () => Promise<ArrayBuffer>): Promise<Response> {
  const etag = `"${version}"`;
  const cacheControl = new URL(request.url).searchParams.get('v') === version ? IMMUTABLE : SHORT;
  if (request.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag, 'Cache-Control': cacheControl } });
  }
  // `next dev`: always redraw, so a layout edit shows without a version bump.
  let hit = process.env.NODE_ENV === 'development' ? undefined : cache.get(key);
  if (!hit || hit.version !== version) {
    const started = performance.now();
    hit = { version, png: await draw() };
    cache.delete(key);
    cache.set(key, hit);
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value as string);
    log.info('og.card', { msg: 'og.card drawn', card: key, ms: Math.round(performance.now() - started) });
  }
  return new Response(hit.png, {
    headers: { 'Content-Type': 'image/png', 'Content-Length': String(hit.png.byteLength), 'Cache-Control': cacheControl, ETag: etag },
  });
}

/** The share image as a data URL for the card, or null when it is gone or not a type the card can draw
 *  (an image replaced in Admin → Media by a WebP keeps its address but can't be drawn). */
export async function shareImageDataUrl(image: { storageKey: string; mimeType: string } | null): Promise<{ dataUrl: string } | null> {
  if (!image || !isShareImageType(image.mimeType)) return null;
  const bytes = await getStorage().get(image.storageKey);
  return bytes ? { dataUrl: `data:${image.mimeType};base64,${bytes.toString('base64')}` } : null;
}

/** Test hook. */
export function clearCardCache(): void {
  cache.clear();
}
