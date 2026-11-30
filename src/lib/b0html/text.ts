// The text version of a blog0 HTML explainer (SMA-91 follow-up): what a reader would read, at the
// initial values, as plain blocks and Markdown. Made at upload from the server snapshot and stored
// with the HTML; it is never shown as a Read mode (HTML is the reading) but feeds what needs text:
// the meta description and JSON-LD for search, RSS and newsletter excerpts, and later TLDR.
// Deterministic, no AI. Parts hidden at the initial values (data-b0-when) are left out, so the
// text says what the page says when it opens.

import { attr, hasAttr, type B0Element, type B0Node } from './tree';

export type TextBlockKind = 'h2' | 'h3' | 'h4' | 'p' | 'li' | 'quote' | 'code' | 'label' | 'row' | 'figure';

export interface TextBlock {
  kind: TextBlockKind;
  text: string;
}

export interface ExtractedText {
  blocks: TextBlock[];
  /** The blocks as Markdown (headings, bold labels, list items, quotes, figure notes). */
  markdown: string;
  /** Word count of the blocks. */
  words: number;
}

/** Controls and data: interface, not text. */
const SKIP = new Set(['b0-calc', 'b0-data', 'b0-series', 'b0-mark', 'b0-slider', 'b0-toggle', 'b0-choice', 'b0-play', 'b0-option']);
/** Elements whose own text is one block. */
const TEXT_BLOCK: Record<string, TextBlockKind> = {
  h2: 'h2',
  h3: 'h3',
  h4: 'h4',
  p: 'p',
  li: 'li',
  blockquote: 'quote',
  pre: 'code',
  figcaption: 'p',
  caption: 'p',
  'b0-answer': 'li',
};
/** Containers that never count as inline text of their parent block. */
const NESTED_BLOCKS = new Set(['ul', 'ol', 'table', 'svg', 'figure', 'section', 'b0-info', ...SKIP]);
/** Components whose `label` heads their content (b0-note's heading is already in the snapshot). */
const LABELLED = new Set(['b0-reveal', 'b0-tab', 'b0-side', 'b0-step', 'b0-hotspot']);

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

function hidden(el: B0Element): boolean {
  return hasAttr(el, 'hidden');
}

/** The inline text of a block element: its text without nested lists, tables, pictures or controls. */
function inlineText(el: B0Element): string {
  let out = '';
  for (const c of el.children) {
    if (c.type === 'text') out += c.value;
    else if (!hidden(c) && !NESTED_BLOCKS.has(c.name)) out += c.name === 'br' ? ' ' : inlineText(c);
  }
  return out;
}

function walk(node: B0Node, out: TextBlock[]): void {
  if (node.type === 'text') {
    const t = squash(node.value);
    if (t) out.push({ kind: 'p', text: t }); // stray text directly in a container
    return;
  }
  const el = node;
  if (hidden(el) || SKIP.has(el.name)) return;

  if (el.name === 'svg') {
    const label = attr(el, 'aria-label');
    if (label) out.push({ kind: 'figure', text: squash(label) });
    return;
  }
  if (el.name === 'img') {
    const alt = attr(el, 'alt');
    if (alt) out.push({ kind: 'figure', text: squash(alt) });
    return;
  }
  if (el.name === 'b0-chart') {
    const parts = [attr(el, 'label'), attr(el, 'x-label') && `by ${attr(el, 'x-label')}`, attr(el, 'y-label')].filter(Boolean);
    out.push({ kind: 'figure', text: squash(`Chart: ${parts.join(', ')}`) });
    return;
  }
  if (el.name === 'tr') {
    const cells = el.children.filter((c): c is B0Element => c.type === 'element' && (c.name === 'td' || c.name === 'th')).map((c) => squash(inlineText(c)));
    if (cells.some(Boolean)) out.push({ kind: 'row', text: cells.join(' · ') });
    return;
  }
  if (LABELLED.has(el.name)) {
    const label = attr(el, 'label');
    if (label) out.push({ kind: 'label', text: squash(label) });
  }
  const kind = TEXT_BLOCK[el.name];
  if (kind) {
    const text = squash(inlineText(el));
    if (text) out.push({ kind, text });
    // nested lists inside a list item, a table inside a figure caption …
    for (const c of el.children) if (c.type === 'element' && NESTED_BLOCKS.has(c.name)) walk(c, out);
    return;
  }
  for (const c of el.children) walk(c, out);
}

function toMarkdown(blocks: TextBlock[]): string {
  const lines: string[] = [];
  let prev: TextBlockKind | null = null;
  for (const b of blocks) {
    const listy = b.kind === 'li' || b.kind === 'row';
    if (lines.length && !(listy && (prev === 'li' || prev === 'row'))) lines.push('');
    switch (b.kind) {
      case 'h2':
        lines.push('## ' + b.text);
        break;
      case 'h3':
        lines.push('### ' + b.text);
        break;
      case 'h4':
        lines.push('#### ' + b.text);
        break;
      case 'label':
        lines.push('**' + b.text + '**');
        break;
      case 'li':
      case 'row':
        lines.push('- ' + b.text);
        break;
      case 'quote':
        lines.push('> ' + b.text);
        break;
      case 'code':
        lines.push('```', b.text, '```');
        break;
      case 'figure':
        lines.push('_' + b.text + '_');
        break;
      default:
        lines.push(b.text);
    }
    prev = b.kind;
  }
  return lines.join('\n') + (lines.length ? '\n' : '');
}

/** The text version of a b0-doc (pass the server snapshot, so values read as they open). */
export function extractText(doc: B0Element): ExtractedText {
  const blocks: TextBlock[] = [];
  for (const c of doc.children) walk(c, blocks);
  const words = blocks.reduce((n, b) => n + (b.text ? b.text.split(/\s+/).length : 0), 0);
  return { blocks, markdown: toMarkdown(blocks), words };
}

/** The first real paragraph, for excerpts and descriptions (clipped to `max` characters). */
export function leadParagraph(blocks: readonly TextBlock[], max = 300): string {
  const p = blocks.find((b) => b.kind === 'p' && b.text.split(/\s+/).length >= 8) ?? blocks.find((b) => b.kind === 'p');
  if (!p) return '';
  if (p.text.length <= max) return p.text;
  const cut = p.text.slice(0, max - 1);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), max / 2)).replace(/[\s,;:.!?…—–-]+$/u, '') + '…';
}
