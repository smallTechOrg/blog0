'use client';

import { useRef, useState } from 'react';

import { isShareImageUrl, mediaImagesIn, SHARE_IMAGE_TYPES, SHARE_IMAGE_TYPES_LABEL } from '@/lib/og/share-image';

import { uploadImage } from '../listen/listen-api';

// SMA-149: Write tab → Settings → "Share image". The link-preview card (Slack, LinkedIn, X …)
// always shows the title, topic and formats; a share image is added beside them. The writer
// uploads one or picks an image already in the article. PNG, JPEG or GIF only — the card can't
// draw WebP (src/lib/og/share-image.ts). Saved with the article (Save), like the other settings.

export interface ShareImageFieldProps {
  articleId: string;
  value: string;
  onChange: (url: string) => void;
  bodyMd: string;
  /** The published card's address, to look at it (null before the first publish). */
  cardUrl: string | null;
}

export function ShareImageField({ articleId, value, onChange, bodyMd, cardUrl }: ShareImageFieldProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inArticle = mediaImagesIn(bodyMd);
  const usable = inArticle.filter(isShareImageUrl);
  const skipped = inArticle.length - usable.length;

  async function upload(file: File): Promise<void> {
    setError(null);
    if (!(SHARE_IMAGE_TYPES as readonly string[]).includes(file.type)) {
      setError(`Use a ${SHARE_IMAGE_TYPES_LABEL} image — link previews can’t show WebP.`);
      return;
    }
    setBusy(true);
    const res = await uploadImage(file, { alt: '', articleId });
    setBusy(false);
    if (res.ok) onChange(res.data.asset.url);
    else setError(res.error.message);
  }

  return (
    <div className="admin-field shareimg">
      <span className="admin-label" id={`share-label-${articleId}`}>
        Share image
      </span>
      <div className="shareimg__row">
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element -- an admin thumbnail of an uploaded file
          <img className="shareimg__current" src={value} alt="The share image" />
        ) : (
          <span className="shareimg__none">None</span>
        )}
        <div className="shareimg__actions">
          <button type="button" className="admin-btn admin-btn--small" disabled={busy} onClick={() => fileRef.current?.click()}>
            {busy ? 'Uploading…' : 'Upload…'}
          </button>
          {value ? (
            <button type="button" className="admin-btn admin-btn--small admin-btn--ghost" onClick={() => onChange('')}>
              Remove
            </button>
          ) : null}
          {cardUrl ? (
            <a className="admin-btn admin-btn--small admin-btn--ghost" href={cardUrl} target="_blank" rel="noreferrer">
              See the card
            </a>
          ) : null}
        </div>
        <input
          ref={fileRef}
          type="file"
          hidden
          accept={SHARE_IMAGE_TYPES.join(',')}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void upload(file);
          }}
        />
      </div>
      {usable.length > 0 ? (
        <div className="shareimg__pick" role="group" aria-label="Use an image from this article">
          {usable.map((url) => (
            <button
              key={url}
              type="button"
              className={url === value ? 'shareimg__opt is-on' : 'shareimg__opt'}
              aria-pressed={url === value}
              title="Use this image"
              onClick={() => onChange(url)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- an admin thumbnail of an uploaded file */}
              <img src={url} alt="" />
            </button>
          ))}
        </div>
      ) : null}
      {error ? (
        <span className="admin-error" role="alert">
          {error}
        </span>
      ) : null}
      <span className="admin-hint">
        Link previews on Slack, LinkedIn and X show a card with the title, topic and formats. A share image is shown beside them
        {usable.length > 0 ? ' — upload one or pick one from the article' : ''}. {SHARE_IMAGE_TYPES_LABEL}
        {skipped > 0 ? ` (${skipped} WebP image${skipped === 1 ? '' : 's'} in the article can’t be used)` : ''}.
      </span>
    </div>
  );
}
