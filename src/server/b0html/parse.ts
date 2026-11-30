import 'server-only';

import { parse, type DefaultTreeAdapterMap } from 'parse5';

import type { B0Document, B0Element, B0Node, B0ParseError, Namespace } from '@/lib/b0html/tree';

// parse5 → the neutral b0html tree (src/lib/b0html/tree.ts). parse5 is a WHATWG-compliant parser,
// so it builds the same tree a browser would and reports every parse error with its position —
// the validator rejects a file with any of them (spec/b0html/format-v1.md §2). Comments are
// dropped; <template> contents are never visited (the element itself is not allowed).

type P5Node = DefaultTreeAdapterMap['node'];
type P5Element = DefaultTreeAdapterMap['element'];

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';

function nsOf(uri: string): Namespace {
  return uri === HTML_NS ? 'html' : uri === SVG_NS ? 'svg' : 'other';
}

function convert(el: P5Element): B0Element {
  const children: B0Node[] = [];
  for (const c of el.childNodes) {
    if (c.nodeName === '#text') children.push({ type: 'text', value: (c as DefaultTreeAdapterMap['textNode']).value });
    else if ('tagName' in c) children.push(convert(c as P5Element));
  }
  return {
    type: 'element',
    name: el.tagName,
    ns: nsOf(el.namespaceURI),
    attrs: el.attrs.map((a) => ({ name: a.prefix ? `${a.prefix}:${a.name}` : a.name, value: a.value })),
    children,
    line: el.sourceCodeLocation?.startLine ?? null,
    col: el.sourceCodeLocation?.startCol ?? null,
  };
}

/** Parses a whole HTML file into the validator's tree, with parse errors and line numbers. */
export function parseB0Html(source: string): B0Document {
  const parseErrors: B0ParseError[] = [];
  const document = parse(source, {
    sourceCodeLocationInfo: true,
    onParseError: (e) => parseErrors.push({ code: e.code, line: e.startLine, col: e.startCol }),
  });
  const nodes = document.childNodes as P5Node[];
  const html = nodes.find((n): n is P5Element => 'tagName' in n && (n as P5Element).tagName === 'html');
  return {
    hasDoctype: nodes.some((n) => n.nodeName === '#documentType'),
    html: html ? convert(html) : { type: 'element', name: 'html', ns: 'html', attrs: [], children: [], line: null, col: null },
    parseErrors,
  };
}
