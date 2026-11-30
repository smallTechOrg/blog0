import 'server-only';

import { attr, setAttr, textContent, type B0Element } from '@/lib/b0html/tree';

import { paragraphHash } from '../content/paragraph-ids';

// HTML mode keeps Read's paragraph sharing (tap a paragraph or select words → share/copy with a
// link to it). At upload every plain paragraph and list item of the reader content gets the same
// kind of stable bookmark Read paragraphs get — `p-<8 hex of its text>`, -2, -3 … for repeats — and
// the `para` class the share layer looks for. Elements that already have an id, or whose class or
// text is bound to a value, are left alone; so are answers, options and anything inside a chart.

const NOT_INSIDE = new Set(['b0-answer', 'b0-option', 'b0-chart', 'b0-info', 'svg']);

export function markShareableParagraphs(doc: B0Element): number {
  const seen = new Map<string, number>();
  let marked = 0;
  const visit = (el: B0Element): void => {
    if (NOT_INSIDE.has(el.name)) return;
    const candidate =
      (el.name === 'p' || (el.name === 'li' && !el.children.some((c) => c.type === 'element' && c.name === 'p'))) &&
      attr(el, 'id') === null &&
      attr(el, 'data-b0-class') === null &&
      attr(el, 'data-b0-text') === null &&
      !(attr(el, 'class') ?? '').includes('b0-note__label'); // a callout's heading, not a paragraph
    if (candidate) {
      const text = textContent(el).replace(/\s+/g, ' ').trim();
      if (text.length >= 2) {
        let pid = paragraphHash(text);
        const n = (seen.get(pid) ?? 0) + 1;
        seen.set(pid, n);
        if (n > 1) pid += `-${n}`;
        setAttr(el, 'id', pid);
        setAttr(el, 'class', `${attr(el, 'class') ?? ''} para`.trim());
        marked++;
      }
    }
    for (const c of el.children) if (c.type === 'element') visit(c);
  };
  for (const c of doc.children) if (c.type === 'element') visit(c);
  return marked;
}
