import 'server-only';

import { SHARE_IMAGE_TYPES_LABEL, isShareImageType } from '@/lib/og/share-image';

import type { Executor } from '../db/client';
import { ApiError } from '../http/api';
import { findMediaAssetByKey } from '../media/repo';
import { MEDIA_PREFIX } from '../public/image-dims';

// SMA-149: PATCH /api/admin/articles/:id `shareImage` → the media_asset id stored on the article.

/** '' → null (cleared); a `/media/<key>` address of one of this site's PNG/JPEG/GIF images → its id;
 *  anything else → 422 SHARE_IMAGE_INVALID. */
export async function resolveShareImage(siteId: string, address: string, db: Executor): Promise<string | null> {
  if (address === '') return null;
  const key = address.startsWith(MEDIA_PREFIX) ? address.slice(MEDIA_PREFIX.length) : '';
  const row = key ? await findMediaAssetByKey(siteId, key, db) : null;
  if (!row || row.kind !== 'image') {
    throw new ApiError('SHARE_IMAGE_INVALID', 422, 'The share image must be an image uploaded to this site.');
  }
  if (!isShareImageType(row.mimeType)) {
    throw new ApiError('SHARE_IMAGE_INVALID', 422, `The share image must be ${SHARE_IMAGE_TYPES_LABEL} (link previews can’t show WebP).`);
  }
  return row.id;
}
