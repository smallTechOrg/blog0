// Rebuild, don't trust (spec/b0html/format-v1.md §12.4): stored content is re-serialised from the
// validated tree. As a second line of defence the serialiser itself only emits allow-listed
// element names and drops any attribute that could carry code, so even a validator bug cannot
// turn into markup the browser would execute.

import { COMPONENTS, HTML_ELEMENTS, HTML_VOID, SVG_ELEMENTS } from './spec';
import type { B0Element, B0Node } from './tree';

const ATTR_NAME_RE = /^[a-zA-Z][a-zA-Z0-9-]*$/;
const UNSAFE_ATTR_RE = /^(on|formaction$|srcdoc$|style$|xlink:|xmlns:)/i;

function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function allowedElement(el: B0Element): boolean {
  if (el.ns === 'svg') return SVG_ELEMENTS.has(el.name);
  if (el.ns !== 'html') return false;
  return el.name in HTML_ELEMENTS || el.name in COMPONENTS;
}

function serializeNode(node: B0Node, out: string[]): void {
  if (node.type === 'text') {
    out.push(escapeText(node.value));
    return;
  }
  if (!allowedElement(node)) return;
  out.push('<', node.name);
  for (const { name, value } of node.attrs) {
    if (!ATTR_NAME_RE.test(name) || UNSAFE_ATTR_RE.test(name)) continue;
    if (name === 'xmlns' && node.name !== 'svg') continue;
    out.push(' ', name, '="', escapeAttr(value), '"');
  }
  out.push('>');
  if (node.ns === 'html' && HTML_VOID.has(node.name)) return;
  for (const c of node.children) serializeNode(c, out);
  out.push('</', node.name, '>');
}

/** The inner HTML of an element, rebuilt. */
export function serializeChildren(el: B0Element): string {
  const out: string[] = [];
  for (const c of el.children) serializeNode(c, out);
  return out.join('');
}

/** A complete, valid blog0 HTML v1 file around rebuilt content (the desk's "Download"). */
export function standaloneFile(opts: { title: string; description: string | null; content: string; runtimeUrl: string; lang?: string }): string {
  const lines = [
    '<!doctype html>',
    `<html lang="${escapeAttr(opts.lang ?? 'en')}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeText(opts.title)}</title>`,
  ];
  if (opts.description) lines.push(`<meta name="description" content="${escapeAttr(opts.description)}">`);
  lines.push(`<script src="${escapeAttr(opts.runtimeUrl)}" defer></script>`, '</head>', '<body>', `<b0-doc version="1">${opts.content}</b0-doc>`, '</body>', '</html>', '');
  return lines.join('\n');
}
