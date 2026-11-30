// Live DOM → the parser-neutral b0html tree (src/lib/b0html/tree.ts). The browser has already
// parsed (and repaired) the markup, so there are no line numbers and no parse errors here; the
// desk's parse5 check on upload is authoritative. Call it on a CLONE taken before rendering when
// validating an author's file — rendering adds buttons and wrappers the validator would reject.

import type { B0Document, B0Element, B0Node, Namespace } from '../tree';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';

function nsOf(uri: string | null): Namespace {
  return uri === HTML_NS ? 'html' : uri === SVG_NS ? 'svg' : 'other';
}

/** One element (and its subtree) as a B0Element; `ref` is the live element. */
export function domElement(el: Element): B0Element {
  const ns = nsOf(el.namespaceURI);
  const children: B0Node[] = [];
  for (const c of Array.from(el.childNodes)) {
    if (c.nodeType === 3) children.push({ type: 'text', value: c.nodeValue ?? '' });
    else if (c.nodeType === 1) children.push(domElement(c as Element));
  }
  return {
    type: 'element',
    name: ns === 'html' ? el.localName.toLowerCase() : el.localName,
    ns,
    attrs: Array.from(el.attributes).map((a) => ({ name: a.name, value: a.value })),
    children,
    line: null,
    col: null,
    ref: el,
  };
}

/** A whole document from an <html> element (usually a clone) and whether it had a doctype. */
export function domDocument(html: Element, hasDoctype: boolean): B0Document {
  return { hasDoctype, html: domElement(html), parseErrors: [] };
}
