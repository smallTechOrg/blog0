// What an article's plain address (/p/<slug>) opens (spec/ui.md "Default mode"). Pure.
//
// The writer picks it per article (Write tab → "Opens in"); the stored value is one of OPENS_IN.
// `auto` (the default): the HTML explainer when there is one, else the TLDR deck, else Read. A
// picked mode that isn't published falls back to `auto`, so the address always opens something.

export const OPENS_IN = ['auto', 'tldr', 'read', 'html', 'listen'] as const;
export type OpensIn = (typeof OPENS_IN)[number];

/** A mode the plain address can open ('deck' is TLDR). */
export type PlainMode = 'deck' | 'read' | 'listen' | 'html';

export interface PublishedModes {
  /** The article has a Read body (an HTML-only article has none). */
  read: boolean;
  deck: boolean;
  listen: boolean;
  html: boolean;
}

export function isOpensIn(v: unknown): v is OpensIn {
  return typeof v === 'string' && (OPENS_IN as readonly string[]).includes(v);
}

export function plainModeOf(setting: string, has: PublishedModes): PlainMode {
  switch (setting) {
    case 'tldr':
      if (has.deck) return 'deck';
      break;
    case 'read':
      if (has.read) return 'read';
      break;
    case 'html':
      if (has.html) return 'html';
      break;
    case 'listen':
      if (has.listen) return 'listen';
      break;
  }
  if (has.html) return 'html';
  if (has.deck) return 'deck';
  return 'read';
}

/** Every mode in display order: the default mode first, then Read, TLDR, Listen, HTML. */
export function modeOrder(plain: PlainMode): PlainMode[] {
  const base: PlainMode[] = ['read', 'deck', 'listen', 'html'];
  return [plain, ...base.filter((m) => m !== plain)];
}
