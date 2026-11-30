import 'server-only';

// The stored text version of an HTML explainer (src/lib/b0html/text.ts), and the same derived from
// the stored content for payloads saved before the text version existed.

import { standaloneFile } from '@/lib/b0html/serialize';
import { CANONICAL_RUNTIME_ORIGIN, RUNTIME_PATH } from '@/lib/b0html/spec';
import { extractText, leadParagraph } from '@/lib/b0html/text';
import { walk, type B0Element } from '@/lib/b0html/tree';

import type { HtmlPayload } from '../formats/payload';
import { parseB0Html } from './parse';

export interface HtmlText {
  markdown: string;
  lead: string;
  words: number;
}

/** The text version of a snapshot b0-doc tree. */
export function htmlTextOfTree(doc: B0Element): HtmlText {
  const t = extractText(doc);
  return { markdown: t.markdown, lead: leadParagraph(t.blocks), words: t.words };
}

/** A payload's text version (derived from its content when it predates the stored one). */
export function htmlTextOf(payload: HtmlPayload): HtmlText {
  if (payload.text) return payload.text;
  const file = standaloneFile({ title: payload.title || 'x', description: null, content: payload.content, runtimeUrl: CANONICAL_RUNTIME_ORIGIN + RUNTIME_PATH });
  let doc: B0Element | null = null;
  walk(parseB0Html(file).html, (el) => {
    if (!doc && el.name === 'b0-doc') doc = el;
  });
  return doc ? htmlTextOfTree(doc) : { markdown: '', lead: '', words: 0 };
}
