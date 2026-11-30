// blog0 HTML v1 allow-lists (spec/b0html/format-v1.md §2–§11). Everything the validator accepts is
// listed here; anything not listed is rejected. The author prompt sync test reads these lists.

export const B0HTML_VERSION = '1';
/** The v1.x allow-list version recorded on every accepted upload. Bump the minor on additions. */
// The checker's version (same code on the desk and in the standalone runtime). Bumped with every
// v1 addition, and shown in both places so a stale cached runtime is easy to spot.
// 1.1.0: bars by category, y-labels. 1.2.0: b0-info.
export const VALIDATOR_VERSION = '1.2.0';
export const CANONICAL_RUNTIME_ORIGIN = 'https://blog0.smalltech.in';
export const RUNTIME_PATH = '/b0/v1/runtime.js';
export const SVG_NS_URI = 'http://www.w3.org/2000/svg';

export const LIMITS = {
  fileBytes: 5 * 1024 * 1024,
  imageBytes: 2 * 1024 * 1024,
  elements: 10_000,
  depth: 32,
  values: 100,
  charts: 20,
  points: 2_000,
  csvRows: 2_000,
  csvColumns: 12,
  label: 120,
  optionText: 60,
  dataLabel: 60,
  hotspotLabel: 60,
  feedback: 300,
  ariaLabel: 200,
  title: 200,
  description: 300,
} as const;

// ---------------------------------------------------------------------------------------------
// Attribute value rules: return an error message, or null when the value is fine.
// ---------------------------------------------------------------------------------------------

export type Rule = (value: string) => string | null;

const NUM_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const LEN_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?%?$/;

export const rules = {
  any: ((): Rule => () => null)(),
  text:
    (max: number): Rule =>
    (v) =>
      v.length > max ? `At most ${max} characters (this has ${v.length})` : null,
  required:
    (max: number): Rule =>
    (v) =>
      v.trim() === '' ? 'Must not be empty' : v.length > max ? `At most ${max} characters (this has ${v.length})` : null,
  bool: ((): Rule => (v) => (v === '' || v === 'true' ? null : 'Write this attribute bare, without a value'))(),
  oneOf:
    (...allowed: string[]): Rule =>
    (v) =>
      allowed.includes(v) ? null : `Must be one of: ${allowed.join(', ')}`,
  number: ((): Rule => (v) => (NUM_RE.test(v.trim()) ? null : 'Must be a number'))(),
  int:
    (min: number, max: number): Rule =>
    (v) => {
      if (!/^\d+$/.test(v.trim())) return 'Must be a whole number';
      const n = Number(v);
      return n < min || n > max ? `Must be between ${min} and ${max}` : null;
    },
  range:
    (min: number, max: number): Rule =>
    (v) => {
      if (!NUM_RE.test(v.trim())) return 'Must be a number';
      const n = Number(v);
      return n < min || n > max ? `Must be between ${min} and ${max}` : null;
    },
  length: ((): Rule => (v) => (LEN_RE.test(v.trim()) ? null : 'Must be a number'))(),
  numbers: ((): Rule => (v) => (v.trim().split(/[\s,]+/).every((p) => NUM_RE.test(p)) ? null : 'Must be a list of numbers'))(),
  viewBox: ((): Rule => (v) => {
    const parts = v.trim().split(/[\s,]+/);
    return parts.length === 4 && parts.every((p) => NUM_RE.test(p)) ? null : 'Must be four numbers: min-x min-y width height';
  })(),
  pathData: ((): Rule => (v) => (/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]*$/.test(v) ? null : 'Must be SVG path data (commands and numbers only)'))(),
  transform: ((): Rule => (v) =>
    /^(\s*(translate|rotate|scale|matrix)\(\s*[-+0-9.eE\s,]*\)\s*)+$/.test(v) || v.trim() === ''
      ? null
      : 'Only translate(), rotate(), scale() and matrix() with numbers')(),
  paint: ((): Rule => (v) => (v === 'none' || v === 'currentColor' ? null : 'Only "none" or "currentColor"; set colours with b0-fill-* / b0-stroke-* classes'))(),
  localUrl: ((): Rule => (v) => (/^url\(#[a-z][a-z0-9-]{0,63}\)$/.test(v) ? null : 'Must be url(#id) of an element in this file'))(),
  localHref: ((): Rule => (v) => (/^#[a-z][a-z0-9-]{0,63}$/.test(v) ? null : 'Must be #id of an element in this file'))(),
  id: ((): Rule => (v) => (/^[a-z][a-z0-9-]{0,63}$/.test(v) ? null : 'Lowercase letters, digits and hyphens, starting with a letter (≤ 64)'))(),
  dashArray: ((): Rule => (v) => (v === 'none' || v.trim().split(/[\s,]+/).every((p) => LEN_RE.test(p)) ? null : 'Must be "none" or a list of numbers'))(),
  fontWeight: ((): Rule => (v) => (/^(normal|bold|[4-7]00)$/.test(v) ? null : 'Must be normal, bold or 400–700'))(),
  aspect: ((): Rule => (v) => (/^(none|x(Min|Mid|Max)Y(Min|Mid|Max)( meet| slice)?)$/.test(v) ? null : 'Must be a standard preserveAspectRatio value'))(),
  orient: ((): Rule => (v) => (v === 'auto' || v === 'auto-start-reverse' || NUM_RE.test(v) ? null : 'Must be auto, auto-start-reverse or a number'))(),
  optionValue: ((): Rule => (v) => (/^[a-z0-9_-]{1,32}$/.test(v) ? null : 'Lowercase letters, digits, _ and - (1–32)'))(),
};

// ---------------------------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------------------------

/** Element → its own attributes (on top of the globals). */
export const HTML_ELEMENTS: Record<string, Record<string, Rule>> = {
  h2: {},
  h3: {},
  h4: {},
  p: {},
  ul: {},
  ol: { start: rules.int(0, 100000), reversed: rules.bool },
  li: {},
  blockquote: {},
  pre: {},
  hr: {},
  section: {},
  figure: {},
  figcaption: {},
  table: {},
  caption: {},
  thead: {},
  tbody: {},
  tfoot: {},
  tr: {},
  th: { scope: rules.oneOf('row', 'col', 'rowgroup', 'colgroup'), colspan: rules.int(1, 100), rowspan: rules.int(1, 100) },
  td: { colspan: rules.int(1, 100), rowspan: rules.int(1, 100) },
  a: { href: rules.any }, // checked by checkHref
  abbr: {},
  b: {},
  br: {},
  cite: {},
  code: {},
  em: {},
  i: {},
  kbd: {},
  mark: {},
  q: {},
  s: {},
  small: {},
  span: {},
  strong: {},
  sub: {},
  sup: {},
  time: { datetime: rules.text(64) },
  u: {},
  img: { src: rules.any, alt: rules.text(300), width: rules.int(1, 12000), height: rules.int(1, 12000) }, // src checked by checkImageSrc
};

export const HTML_VOID = new Set(['br', 'hr', 'img']);

/** Inline (phrasing) HTML elements — what b0-answer may contain. */
export const HTML_INLINE = new Set(['a', 'abbr', 'b', 'br', 'cite', 'code', 'em', 'i', 'kbd', 'mark', 'q', 's', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'img']);

export const HTML_GLOBAL_ATTRS: Record<string, Rule> = {
  id: rules.id,
  class: rules.any, // checked by checkClasses
  title: rules.text(300),
  lang: rules.text(35),
  dir: rules.oneOf('ltr', 'rtl', 'auto'),
  'aria-label': rules.text(LIMITS.ariaLabel),
  'aria-describedby': rules.any, // ids checked after the walk
  'aria-hidden': rules.oneOf('true', 'false'),
};

// ---------------------------------------------------------------------------------------------
// SVG
// ---------------------------------------------------------------------------------------------

export const SVG_ELEMENTS = new Set(['svg', 'g', 'defs', 'title', 'desc', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'marker', 'use', 'clipPath']);
/** SVG elements that may hold text. */
export const SVG_TEXT_ELEMENTS = new Set(['text', 'tspan', 'title', 'desc']);

export const SVG_ATTRS: Record<string, Rule> = {
  viewBox: rules.viewBox,
  width: rules.length,
  height: rules.length,
  preserveAspectRatio: rules.aspect,
  xmlns: rules.oneOf('http://www.w3.org/2000/svg'),
  id: rules.id,
  class: rules.any, // checkClasses
  x: rules.length,
  y: rules.length,
  x1: rules.length,
  y1: rules.length,
  x2: rules.length,
  y2: rules.length,
  cx: rules.length,
  cy: rules.length,
  r: rules.length,
  rx: rules.length,
  ry: rules.length,
  dx: rules.numbers,
  dy: rules.numbers,
  d: rules.pathData,
  points: rules.numbers,
  transform: rules.transform,
  'stroke-width': rules.length,
  'stroke-linecap': rules.oneOf('butt', 'round', 'square'),
  'stroke-linejoin': rules.oneOf('miter', 'round', 'bevel'),
  'stroke-dasharray': rules.dashArray,
  'stroke-dashoffset': rules.length,
  opacity: rules.range(0, 1),
  'fill-opacity': rules.range(0, 1),
  'stroke-opacity': rules.range(0, 1),
  fill: rules.paint,
  stroke: rules.paint,
  'font-size': rules.length,
  'font-weight': rules.fontWeight,
  'text-anchor': rules.oneOf('start', 'middle', 'end'),
  'dominant-baseline': rules.oneOf('auto', 'middle', 'central', 'hanging', 'alphabetic', 'text-before-edge', 'text-after-edge', 'mathematical', 'ideographic'),
  'marker-start': rules.localUrl,
  'marker-mid': rules.localUrl,
  'marker-end': rules.localUrl,
  markerWidth: rules.length,
  markerHeight: rules.length,
  refX: rules.length,
  refY: rules.length,
  orient: rules.orient,
  markerUnits: rules.oneOf('strokeWidth', 'userSpaceOnUse'),
  'clip-path': rules.localUrl,
  href: rules.localHref, // `use` only (checked in the validator)
  role: rules.oneOf('img'), // outer svg only
  'aria-label': rules.text(LIMITS.ariaLabel),
  'aria-hidden': rules.oneOf('true', 'false'),
};

/** Attributes `data-b0-bind-*` may set. */
export const BINDABLE_SVG_ATTRS = ['x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'opacity', 'fill-opacity', 'stroke-opacity', 'stroke-width', 'stroke-dashoffset'] as const;

// ---------------------------------------------------------------------------------------------
// Classes (§5)
// ---------------------------------------------------------------------------------------------

export const COLOR_TOKENS = ['text', 'muted', 'faint', 'accent', 'accent-soft', 'surface', 'surface2', 'bg', 'border', 's1', 's2', 's3', 's4', 's5', 's6'] as const;
const INK_ON = ['span', 'p', 'strong', 'em', 'li', 'th', 'td'];
const WIDE_ON = ['figure', 'section', 'table', 'svg', 'b0-chart', 'b0-steps', 'b0-hotspots'];

export interface ClassDef {
  /** Class family for the same-family rule (fill / stroke / ink), or null. */
  family: 'fill' | 'stroke' | 'ink' | null;
  /** 'svg' = any SVG element; otherwise the element names it may be used on. */
  on: 'svg' | readonly string[];
}

export const CLASSES: Record<string, ClassDef> = (() => {
  const out: Record<string, ClassDef> = {};
  for (const c of COLOR_TOKENS) {
    out[`b0-fill-${c}`] = { family: 'fill', on: 'svg' };
    out[`b0-stroke-${c}`] = { family: 'stroke', on: 'svg' };
    out[`b0-ink-${c}`] = { family: 'ink', on: INK_ON };
  }
  out['b0-lead'] = { family: null, on: ['p'] };
  out['b0-wide'] = { family: null, on: WIDE_ON };
  out['b0-cols-2'] = { family: null, on: ['section'] };
  out['b0-center'] = { family: null, on: ['p', 'figure', 'section'] };
  out['b0-hl'] = { family: null, on: ['span', 'mark', 'strong'] };
  out['b0-label'] = { family: null, on: ['text', 'tspan'] };
  out['b0-mono'] = { family: null, on: ['span', 'text', 'tspan'] };
  return out;
})();

export function classAllowedOn(def: ClassDef, el: { name: string; ns: string }): boolean {
  if (def.on === 'svg') return el.ns === 'svg';
  if (el.ns === 'svg' && el.name === 'svg') return def.on.includes('svg');
  return def.on.includes(el.name);
}

// ---------------------------------------------------------------------------------------------
// Components (§7)
// ---------------------------------------------------------------------------------------------

export type AttrKind =
  | { k: 'rule'; rule: Rule }
  | { k: 'label'; max: number }
  | { k: 'name' }
  | { k: 'expr' }
  | { k: 'format' }
  | { k: 'columns' };

export type ValueKind = 'slider' | 'toggle' | 'choice' | 'steps' | 'tabs' | 'play' | 'calc';

export interface ComponentDef {
  attrs: Record<string, AttrKind>;
  required: readonly string[];
  /** Child component: only directly inside one of these parents. */
  parent?: readonly string[];
  /** The component holds no content. */
  empty?: boolean;
  /** Text only (no elements). */
  textOnly?: boolean;
  /** Inline content only (b0-answer). */
  inlineOnly?: boolean;
  /** Flow content without components (b0-hotspot). */
  noComponents?: boolean;
  /** `name` defines a value of this kind. */
  defines?: ValueKind;
  /** Accepts data-b0-when (child components don't, except series/mark). */
  when: boolean;
}

const label = (max: number = LIMITS.label): AttrKind => ({ k: 'label', max });
const rule = (r: Rule): AttrKind => ({ k: 'rule', rule: r });
const NAME: AttrKind = { k: 'name' };
const EXPR: AttrKind = { k: 'expr' };
const FORMAT: AttrKind = { k: 'format' };

export const COMPONENTS: Record<string, ComponentDef> = {
  'b0-doc': { attrs: { version: rule(rules.oneOf('1')) }, required: ['version'], when: false },
  'b0-note': { attrs: { kind: rule(rules.oneOf('note', 'key', 'warn')), label: label() }, required: [], when: true },
  'b0-reveal': { attrs: { label: label(), open: rule(rules.bool) }, required: ['label'], when: true },
  'b0-tabs': { attrs: { name: NAME, value: rule(rules.int(1, 8)) }, required: [], defines: 'tabs', when: true },
  'b0-tab': { attrs: { label: label() }, required: ['label'], parent: ['b0-tabs'], when: false },
  'b0-compare': { attrs: {}, required: [], when: true },
  'b0-side': { attrs: { label: label() }, required: ['label'], parent: ['b0-compare'], when: false },
  'b0-steps': { attrs: { name: NAME, value: rule(rules.int(1, 30)) }, required: [], defines: 'steps', when: true },
  'b0-stage': { attrs: {}, required: [], parent: ['b0-steps'], when: false },
  'b0-step': { attrs: { label: label() }, required: ['label'], parent: ['b0-steps'], when: false },
  'b0-quiz': { attrs: { multiple: rule(rules.bool) }, required: [], when: true },
  'b0-prompt': { attrs: {}, required: [], parent: ['b0-quiz'], when: false },
  'b0-answer': { attrs: { correct: rule(rules.bool), feedback: rule(rules.text(LIMITS.feedback)) }, required: [], parent: ['b0-quiz'], inlineOnly: true, when: false },
  'b0-slider': {
    attrs: { name: NAME, label: label(), min: rule(rules.number), max: rule(rules.number), step: rule(rules.number), value: rule(rules.number), format: FORMAT },
    required: ['name', 'label', 'min', 'max'],
    empty: true,
    defines: 'slider',
    when: true,
  },
  'b0-toggle': { attrs: { name: NAME, label: label(), value: rule(rules.oneOf('on', 'off')) }, required: ['name', 'label'], empty: true, defines: 'toggle', when: true },
  'b0-play': {
    attrs: { name: NAME, label: label(), from: rule(rules.number), to: rule(rules.number), duration: rule(rules.range(0.2, 120)), loop: rule(rules.bool), autoplay: rule(rules.bool) },
    required: ['name', 'label', 'duration'],
    empty: true,
    defines: 'play',
    when: true,
  },
  'b0-choice': { attrs: { name: NAME, label: label(), value: rule(rules.optionValue) }, required: ['name', 'label'], defines: 'choice', when: true },
  'b0-option': { attrs: { value: rule(rules.optionValue) }, required: ['value'], parent: ['b0-choice'], textOnly: true, when: false },
  'b0-calc': { attrs: { name: NAME, expr: EXPR }, required: ['name', 'expr'], empty: true, defines: 'calc', when: false },
  'b0-value': { attrs: { expr: EXPR, format: FORMAT }, required: ['expr'], empty: true, when: true },
  // v1 addition (1.2.0): an inline "i" that opens a short explanation (the term in `label`).
  'b0-info': { attrs: { label: label(60) }, required: [], inlineOnly: true, when: true },
  'b0-chart': {
    attrs: {
      type: rule(rules.oneOf('line', 'area', 'bar', 'scatter')),
      label: label(),
      'x-label': label(),
      'y-label': label(),
      'x-format': FORMAT,
      'y-format': FORMAT,
      'y-min': EXPR,
      'y-max': EXPR,
      x: { k: 'columns' },
      y: { k: 'columns' },
      // v1 addition: legend names for the y columns, comma-separated, in the same order
      'y-labels': label(400),
    },
    required: ['type', 'label'],
    when: true,
  },
  'b0-series': {
    attrs: { label: label(), expr: EXPR, from: EXPR, to: EXPR, step: EXPR, color: rule(rules.oneOf('s1', 's2', 's3', 's4', 's5', 's6')) },
    required: ['label', 'expr', 'from', 'to'],
    parent: ['b0-chart'],
    empty: true,
    when: true,
  },
  'b0-data': { attrs: {}, required: [], parent: ['b0-chart'], textOnly: true, when: false },
  'b0-mark': { attrs: { x: EXPR, label: label() }, required: ['x', 'label'], parent: ['b0-chart'], empty: true, when: true },
  'b0-hotspots': { attrs: {}, required: [], when: true },
  'b0-hotspot': {
    attrs: { x: rule(rules.range(0, 100)), y: rule(rules.range(0, 100)), label: label(LIMITS.hotspotLabel) },
    required: ['x', 'y', 'label'],
    parent: ['b0-hotspots'],
    noComponents: true,
    when: false,
  },
};

export const CHILD_COMPONENTS = new Set(Object.entries(COMPONENTS).filter(([, d]) => d.parent).map(([n]) => n));
/** Components that may not contain another of the same kind. */
export const NO_SELF_NESTING = new Set(['b0-note', 'b0-reveal', 'b0-tabs', 'b0-compare', 'b0-steps', 'b0-quiz', 'b0-chart', 'b0-hotspots']);

/** Binding attributes (§8). */
export const BIND_PREFIX = 'data-b0-bind-';
export const TRANSFORM_BINDINGS = ['data-b0-translate', 'data-b0-rotate', 'data-b0-origin', 'data-b0-scale'] as const;

/** Elements the snapshot/serialiser may add on top of the author allow-list (never accepted from authors). */
export const SNAPSHOT_ATTRS = new Set(['hidden', 'data-b0-base-class', 'data-b0-initial']);
