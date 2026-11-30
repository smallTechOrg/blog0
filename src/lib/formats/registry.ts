// The single list of format kinds (spec/architecture.md §5). Pure + isomorphic.
// The DB stores article_format.kind as free text, so adding a kind here needs no migration.

export const FORMAT_KINDS = ['read', 'tldr', 'listen', 'html'] as const;
export type FormatKind = (typeof FORMAT_KINDS)[number];
/** text_changed = Listen's non-blocking "recording may not match the text" warning. */
export type FormatStatus = 'missing' | 'generating' | 'failed' | 'ready' | 'stale' | 'text_changed';
export const FORMATS: Record<FormatKind, { label: string; icon: 'text' | 'bolt' | 'headphones' | 'pointer' }> = {
  read: { label: 'Read', icon: 'text' },
  tldr: { label: 'TLDR', icon: 'bolt' },
  listen: { label: 'Listen', icon: 'headphones' },
  // SMA-91: an interactive explainer uploaded as one blog0 HTML v1 file (spec/capabilities/html-mode.md).
  html: { label: 'HTML', icon: 'pointer' },
};
