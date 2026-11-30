'use client';

import type { DeckLine } from './deck-edit';

// The ordered draft deck (spec/ui.md §4 TLDR tab → Deck): ordinal, verbatim line, meta line
// ("AI" / "Added by you" / "Image"; no relevance scores — SMA-52),
// ↑ ↓ ✕; lines that vanished from the text are flagged. No reasons anywhere (Phase 8).

export interface DeckListProps {
  lines: readonly DeckLine[];
  onMove: (pos: number, delta: -1 | 1) => void;
  onRemove: (sid: string) => void;
  /** Edit an image line's caption / alt text (SMA-49). */
  onEditImage?: (sid: string, patch: { text?: string; alt?: string }) => void;
  /** Edit a live line's caption (TLDR live slides). */
  onEditLive?: (sid: string, text: string) => void;
  disabled?: boolean;
}

const LIVE_KIND: Record<string, string> = { chart: 'Chart', hotspots: 'Picture with points', compare: 'Comparison', quiz: 'Quiz', figure: 'Figure' };

export function DeckList({ lines, onMove, onRemove, onEditImage, onEditLive, disabled }: DeckListProps) {
  return (
    <ol className="deck">
      {lines.map((l, i) => {
        const n = i + 1;
        return (
          <li key={l.sid} className={l.missing ? 'deck__item is-missing' : 'deck__item'}>
            <span className="deck__ord mono" aria-hidden="true">
              {String(n).padStart(2, '0')}
            </span>
            <div className="deck__body">
              {l.image ? (
                <div className="deck__image">
                  {/* eslint-disable-next-line @next/next/no-img-element -- admin thumbnail of an uploaded image */}
                  <img className="deck__thumb" src={l.image.url} alt={l.image.alt} width={96} />
                  <div className="deck__imgfields">
                    <input
                      className="admin-input"
                      type="text"
                      maxLength={200}
                      placeholder="Caption (optional)"
                      aria-label={`Caption for slide ${n}`}
                      value={l.text}
                      disabled={disabled}
                      onChange={(e) => onEditImage?.(l.sid, { text: e.target.value })}
                    />
                    <input
                      className="admin-input"
                      type="text"
                      maxLength={200}
                      placeholder="Alt text — describe the image"
                      aria-label={`Alt text for slide ${n}`}
                      value={l.image.alt}
                      disabled={disabled}
                      onChange={(e) => onEditImage?.(l.sid, { alt: e.target.value })}
                    />
                  </div>
                </div>
              ) : l.live ? (
                <div className="deck__live">
                  <p className="deck__text">
                    <span className="deck__livebadge">Live · {LIVE_KIND[l.live.kind] ?? 'Piece'}</span> {l.live.label}
                  </p>
                  <input
                    className="admin-input"
                    type="text"
                    maxLength={200}
                    placeholder="Caption (optional) — one line about what to try"
                    aria-label={`Caption for slide ${n}`}
                    value={l.text}
                    disabled={disabled}
                    onChange={(e) => onEditLive?.(l.sid, e.target.value)}
                  />
                </div>
              ) : (
                <p className="deck__text">{l.text}</p>
              )}
              {l.missing ? <p className="deck__missing">{l.live ? 'No longer in the HTML (the slide keeps its copy)' : 'No longer in the article'}</p> : null}
              <p className="deck__meta">{l.source === 'jev' ? 'AI' : l.image ? 'Image' : l.live ? 'Interactive piece of the HTML' : 'Added by you'}</p>
            </div>
            <div className="deck__tools">
              <button
                type="button"
                className="iconbtn deck__btn"
                onClick={() => onMove(i, -1)}
                disabled={disabled || i === 0}
                aria-label={`Move line ${n} up`}
              >
                ↑
              </button>
              <button
                type="button"
                className="iconbtn deck__btn"
                onClick={() => onMove(i, 1)}
                disabled={disabled || i === lines.length - 1}
                aria-label={`Move line ${n} down`}
              >
                ↓
              </button>
              <button
                type="button"
                className="iconbtn deck__btn"
                onClick={() => onRemove(l.sid)}
                disabled={disabled}
                aria-label={`Remove line ${n}`}
              >
                ✕
              </button>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
