// Live pieces (TLDR live slides): the self-contained interactive parts of a blog0 HTML explainer —
// a chart, a picture with hotspots, a comparison, a quiz, a figure — each made into its own small
// blog0 HTML content that renders on its own: the piece, plus every control (slider, toggle, choice,
// play) and calculation it reads, at the initial values. Made at upload from the validated tree
// (so a slide is as safe as HTML mode: blog0's components only, re-serialised, no author code).
// A piece that reads the current tab or step is left out: it only makes sense inside that walkthrough.

import { parseExpr, exprNames, splitTopLevel } from './expr';
import { serializeChildren } from './serialize';
import { snapshot } from './snapshot';
import { attr, cloneTree, setAttr, textContent, type B0Element } from './tree';
import type { B0Model } from './validate';

export type PieceKind = 'chart' | 'hotspots' | 'compare' | 'quiz' | 'figure';

export interface LivePiece {
  /** The element's id (assigned `b0-piece-N` when it had none). */
  ref: string;
  kind: PieceKind;
  /** What the piece shows, for the desk and as a default caption. */
  label: string;
  /** Ready-to-render content (inner HTML of a `.b0doc`), at the initial values. */
  html: string;
  /** The text just before the piece (for placing it among the summary's lines). */
  after: string;
}

export const MAX_PIECES = 20;
const MAX_PIECE_HTML = 400_000;
const EMBEDDABLE = new Set(['slider', 'toggle', 'choice', 'play', 'calc']);
const TEXT_BLOCKS = new Set(['p', 'h2', 'h3', 'h4', 'li', 'figcaption', 'blockquote']);

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

function kindOf(el: B0Element): PieceKind | null {
  switch (el.name) {
    case 'b0-chart':
      return 'chart';
    case 'b0-hotspots':
      return 'hotspots';
    case 'b0-compare':
      return 'compare';
    case 'b0-quiz':
      return 'quiz';
    case 'figure':
      return el.children.some((c) => c.type === 'element' && (c.name === 'svg' || c.name === 'img' || c.name === 'b0-chart')) ? 'figure' : null;
    default:
      return null;
  }
}

function labelOf(el: B0Element, kind: PieceKind): string {
  const child = (name: string) => el.children.find((c): c is B0Element => c.type === 'element' && c.name === name);
  switch (kind) {
    case 'chart':
      return attr(el, 'label') ?? 'Chart';
    case 'hotspots': {
      const pic = child('svg') ?? child('img');
      return (pic && (attr(pic, 'aria-label') ?? attr(pic, 'alt'))) || squash(textContent(child('figcaption') ?? el)).slice(0, 120) || 'Picture with points';
    }
    case 'figure': {
      const cap = child('figcaption');
      if (cap && squash(textContent(cap))) return squash(textContent(cap));
      const pic = child('svg') ?? child('img') ?? child('b0-chart');
      return (pic && (attr(pic, 'aria-label') ?? attr(pic, 'alt') ?? attr(pic, 'label'))) || 'Figure';
    }
    case 'compare': {
      const sides = el.children.filter((c): c is B0Element => c.type === 'element' && c.name === 'b0-side').map((s) => attr(s, 'label') ?? '');
      return sides.filter(Boolean).join(' vs ') || 'Comparison';
    }
    case 'quiz': {
      const prompt = child('b0-prompt');
      return prompt ? squash(textContent(prompt)).slice(0, 120) : 'Quiz';
    }
  }
}

/** Every value name an element's subtree reads (expressions, bindings), whether defined or not. */
function namesRead(root: B0Element, out: Set<string>): void {
  const add = (src: string | null) => {
    if (!src) return;
    try {
      exprNames(parseExpr(src), out);
    } catch {
      /* not an expression (a plain number, a column name …) */
    }
  };
  const visit = (el: B0Element) => {
    for (const { name, value } of el.attrs) {
      if (name === 'data-b0-class') {
        for (const pair of value.split(';')) add(pair.slice(pair.indexOf(':') + 1));
      } else if (name === 'data-b0-translate' || name === 'data-b0-origin') {
        for (const part of splitTopLevel(value)) add(part);
      } else if (name.startsWith('data-b0-') && name !== 'data-b0-format' && name !== 'data-b0-base-class') {
        add(value);
      } else if (['expr', 'from', 'to', 'step', 'y-min', 'y-max'].includes(name) || (name === 'x' && el.name === 'b0-mark')) {
        add(value);
      }
    }
    for (const c of el.children) if (c.type === 'element') visit(c);
  };
  visit(root);
}

/** The value names the piece needs, through every calculation it reads; null when it reads a tab or step. */
function closure(el: B0Element, model: B0Model): Set<string> | null {
  const direct = new Set<string>();
  namesRead(el, direct);
  const need = new Set<string>();
  const queue = [...direct];
  while (queue.length) {
    const n = queue.pop()!;
    const def = model.values.get(n);
    if (!def || need.has(n)) continue;
    if (!EMBEDDABLE.has(def.kind)) return null;
    need.add(n);
    if (def.expr) for (const m of exprNames(def.expr)) queue.push(m);
  }
  return need;
}

function contains(outer: B0Element, inner: B0Element): boolean {
  if (outer === inner) return true;
  return outer.children.some((c) => c.type === 'element' && contains(c, inner));
}

/**
 * The live pieces of a validated document, in document order. Assigns `b0-piece-N` ids to pieces
 * without one, ON `doc` — call it before serialising the stored source and content, so the ids are
 * in both and slides can point back to their piece.
 */
export function extractPieces(doc: B0Element, model: B0Model): LivePiece[] {
  const found: Array<{ el: B0Element; kind: PieceKind; after: string }> = [];
  let lastText = '';
  const usedIds = new Set<string>();
  const collectIds = (el: B0Element) => {
    const id = attr(el, 'id');
    if (id) usedIds.add(id);
    for (const c of el.children) if (c.type === 'element') collectIds(c);
  };
  collectIds(doc);

  const walk = (el: B0Element, inWalkthrough: boolean): void => {
    const kind = kindOf(el);
    if (kind && !inWalkthrough && attr(el, 'data-b0-when') === null) {
      found.push({ el, kind, after: lastText });
      return; // one piece; nothing inside it is a piece of its own
    }
    if (TEXT_BLOCKS.has(el.name)) {
      const t = squash(textContent(el));
      if (t) lastText = t.slice(0, 300);
    }
    const walkthrough = inWalkthrough || el.name === 'b0-steps';
    for (const c of el.children) if (c.type === 'element') walk(c, walkthrough);
  };
  for (const c of doc.children) if (c.type === 'element') walk(c, false);

  const pieces: LivePiece[] = [];
  let n = 0;
  for (const { el, kind, after } of found) {
    if (pieces.length >= MAX_PIECES) break;
    const need = closure(el, model);
    if (!need) continue;
    let ref = attr(el, 'id');
    if (!ref) {
      do ref = `b0-piece-${++n}`;
      while (usedIds.has(ref));
      usedIds.add(ref);
      setAttr(el, 'id', ref);
    }
    // controls and calculations the piece reads that live outside it come along, before it
    const extras: B0Element[] = [];
    for (const name of need) {
      const def = model.values.get(name)!;
      if (!contains(el, def.el)) extras.push(cloneTree(def.el));
    }
    extras.sort((a, b) => (a.name === 'b0-calc' ? 1 : 0) - (b.name === 'b0-calc' ? 1 : 0)); // controls first
    const root: B0Element = { type: 'element', name: 'b0-doc', ns: 'html', attrs: [], children: [...extras, cloneTree(el)], line: null, col: null };
    const html = serializeChildren(snapshot(root, model));
    if (html.length > MAX_PIECE_HTML) continue;
    pieces.push({ ref, kind, label: squash(labelOf(el, kind)).slice(0, 200), html, after });
  }
  return pieces;
}
