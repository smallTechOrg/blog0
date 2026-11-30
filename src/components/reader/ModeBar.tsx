'use client';

import { Icon } from '@/components/design/Icon';

/* The strip above the content: which mode this is, the title, and an X.
   In Read the X is the way back to all articles (it replaces the old back
   link); in Listen it returns to Read, the way the deck's X does. */
export interface ModeBarProps {
  mode: 'read' | 'listen' | 'html';
  title: string;
  onClose: () => void;
  /** The X's label; defaults to "Back to all articles" (Read) / "Close the player" (Listen). */
  closeLabel?: string;
  /** SMA-51: the desk editor for this article — only passed to a signed-in author/admin. */
  editHref?: string;
}

export function ModeBar({ mode, title, onClose, closeLabel, editHref }: ModeBarProps) {
  const listening = mode === 'listen';
  /* SMA-91: HTML, like Listen, closes back to Read */
  const label = listening ? 'Listen' : mode === 'html' ? 'HTML' : 'Read';
  return (
    <div className="modebar">
      <div className="modebar__crumb">
        <span className="modebar__mode">{label}</span>
        <span className="modebar__sep" aria-hidden="true" />
        <span className="modebar__title">{title}</span>
      </div>
      {editHref ? (
        <a className="editlink" href={editHref}>
          Edit
        </a>
      ) : null}
      <button
        className="modebar__x"
        type="button"
        aria-label={closeLabel ?? (listening ? 'Close the player' : mode === 'html' ? 'Back to Read' : 'Back to all articles')}
        onClick={onClose}
      >
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}
