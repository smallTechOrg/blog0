// The parser-neutral document tree the validator, snapshot and serialiser work on. Two adapters
// build it: parse5 on the server (src/server/b0html/parse.ts — line numbers + parse errors) and the
// live DOM in the browser runtime (src/lib/b0html/runtime/dom-tree.ts — no line numbers).
// Comments are dropped by both adapters; they are never kept.

export type Namespace = 'html' | 'svg' | 'other';

export interface B0Attr {
  name: string;
  value: string;
}

export interface B0Element {
  type: 'element';
  /** Lowercase for HTML; SVG keeps its case (`clipPath`, `viewBox` is an attribute). */
  name: string;
  ns: Namespace;
  attrs: B0Attr[];
  children: B0Node[];
  line: number | null;
  col: number | null;
  /** The live DOM element (browser adapter only). */
  ref?: unknown;
}

export interface B0Text {
  type: 'text';
  value: string;
}

export type B0Node = B0Element | B0Text;

export interface B0ParseError {
  code: string;
  line: number | null;
  col: number | null;
}

export interface B0Document {
  hasDoctype: boolean;
  /** The `<html>` element (parsers always create one). */
  html: B0Element;
  parseErrors: B0ParseError[];
}

export function attr(el: B0Element, name: string): string | null {
  for (const a of el.attrs) if (a.name === name) return a.value;
  return null;
}

export function hasAttr(el: B0Element, name: string): boolean {
  return el.attrs.some((a) => a.name === name);
}

export function setAttr(el: B0Element, name: string, value: string): void {
  const found = el.attrs.find((a) => a.name === name);
  if (found) found.value = value;
  else el.attrs.push({ name, value });
}

export function removeAttr(el: B0Element, name: string): void {
  el.attrs = el.attrs.filter((a) => a.name !== name);
}

export function childElements(el: B0Element): B0Element[] {
  return el.children.filter((c): c is B0Element => c.type === 'element');
}

export function textContent(node: B0Node): string {
  if (node.type === 'text') return node.value;
  return node.children.map(textContent).join('');
}

export function isBlank(node: B0Node): boolean {
  return node.type === 'text' && node.value.trim() === '';
}

/** Depth-first walk (elements only), parent first. */
export function walk(el: B0Element, visit: (el: B0Element, parent: B0Element | null) => void, parent: B0Element | null = null): void {
  visit(el, parent);
  for (const c of el.children) if (c.type === 'element') walk(c, visit, el);
}

export function cloneTree<T extends B0Node>(node: T): T {
  if (node.type === 'text') return { ...node };
  const el = node as B0Element;
  return { ...el, attrs: el.attrs.map((a) => ({ ...a })), children: el.children.map(cloneTree) } as T;
}
