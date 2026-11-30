'use client';

import { Icon, type IconName } from '@/components/design/Icon';
import { cx } from '@/components/design/motion';

export type ReaderMode = 'read' | 'tldr' | 'listen' | 'html';

/* Each way in carries its own duration, so the capsule is the one place
   that answers "how long will this take me". The same capsule docks under
   the article, sits in the TLDR deck's foot and in the card's Listen sheet. */
export interface ModeCapsuleProps {
  /** Which mode is lit (`tldr` while the deck is open). */
  active: ReaderMode;
  /** Minutes; `tldr: null` hides TLDR (no published summary, no tab); `listen: null` hides Listen — no recording, no tab (SMA-41). */
  times: { read: number; tldr: number | null; listen: number | null };
  onPick: (mode: ReaderMode) => void;
  /** Extra class on `.modes` (the deck's `modes--deck`). */
  className?: string;
  /** `false` disables a mode that has a time but no way to open it from here. */
  enabled?: Partial<Record<ReaderMode, boolean>>;
  /** SMA-91: the article has a published HTML mode — the capsule shows HTML ("interactive" instead of minutes). Hidden otherwise. */
  hasHtml?: boolean;
  /** SMA-91: `false` for an HTML-only article (no Read body) — the Read tab is hidden, and so is a
   *  TLDR without a deck (there is no text to summarise). */
  hasRead?: boolean;
  /** The article's default mode (what /p/<slug> opens): shown first; the others keep their order. */
  first?: ReaderMode;
}

const MODES: Array<[ReaderMode, string, IconName]> = [
  ['read', 'Read', 'text'],
  ['tldr', 'TLDR', 'bolt'],
  ['listen', 'Listen', 'headphones'],
  ['html', 'HTML', 'pointer'],
];

/** The disabled reason per mode (a mode without a time is hidden, so these are fallbacks). */
const MISSING: Record<ReaderMode, { title: string; aria: string }> = {
  read: { title: '', aria: 'Read' },
  tldr: { title: '', aria: 'TLDR' }, // never shown: without a published deck the tab is hidden
  listen: { title: '', aria: 'Listen' }, // never shown: without a recording the tab is hidden
  html: { title: '', aria: 'HTML' }, // never shown: without a published HTML mode the tab is hidden
};

/** The Read / TLDR / Listen capsule (design `.modes.modes--timed`). Place inside `.modedock`. */
export function ModeCapsule({ active, times, onPick, className, enabled, hasHtml = false, hasRead = true, first }: ModeCapsuleProps) {
  const order = first ? [...MODES.filter(([k]) => k === first), ...MODES.filter(([k]) => k !== first)] : MODES;
  return (
    <div className={cx('modes', className, 'modes--timed')} role="tablist" aria-label="How to take this in">
      {order.filter(([key]) => (key !== 'listen' || times.listen != null) && (key !== 'html' || hasHtml) && (key !== 'read' || hasRead) && (key !== 'tldr' || times.tldr != null)).map(([key, label, icon]) => {
        const on = active === key;
        if (key === 'html') {
          return (
            <button
              key={key}
              type="button"
              className={cx('mode', on && 'is-on')}
              role="tab"
              aria-selected={on ? 'true' : 'false'}
              aria-label="HTML — interactive"
              disabled={enabled?.html === false}
              onClick={() => onPick(key)}
            >
              <Icon name={icon} size={14} />
              <span className="mode__t">{label}</span>
              <span className="mode__d">interactive</span>
            </button>
          );
        }
        const min = times[key];
        const missing = min == null;
        return (
          <button
            key={key}
            type="button"
            className={cx('mode', on && 'is-on')}
            role="tab"
            aria-selected={on ? 'true' : 'false'}
            aria-label={missing ? MISSING[key].aria : label + ' — ' + min + ' min'}
            disabled={missing || enabled?.[key] === false}
            title={missing ? MISSING[key].title : undefined}
            onClick={() => onPick(key)}
          >
            <Icon name={icon} size={14} />
            <span className="mode__t">{label}</span>
            <span className="mode__d">{min != null ? min + ' min' : '—'}</span>
          </button>
        );
      })}
    </div>
  );
}
