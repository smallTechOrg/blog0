// blog0 HTML v1 validator (spec/b0html/format-v1.md §12). Pure + isomorphic: it runs on the
// server (parse5 tree, authoritative) and in the author's browser (DOM tree). Code, not AI: the
// same file always gets the same answer. Allow-list only — anything not in ./spec is an error.

import { evaluate, ExprError, exprNames, NAME_RE, parseExpr, RESERVED_NAMES, splitTopLevel, typeOf, type Expr, type Value, type ValueType } from './expr';
import { parseFormat } from './format';
import {
  BINDABLE_SVG_ATTRS,
  BIND_PREFIX,
  CANONICAL_RUNTIME_ORIGIN,
  CLASSES,
  classAllowedOn,
  COMPONENTS,
  HTML_ELEMENTS,
  HTML_GLOBAL_ATTRS,
  HTML_INLINE,
  LIMITS,
  NO_SELF_NESTING,
  RUNTIME_PATH,
  SVG_ATTRS,
  SVG_ELEMENTS,
  SVG_TEXT_ELEMENTS,
  TRANSFORM_BINDINGS,
  type ComponentDef,
  type ValueKind,
} from './spec';
import { attr, childElements, hasAttr, isBlank, textContent, type B0Document, type B0Element } from './tree';

export type B0IssueCode =
  | 'B0_PARSE'
  | 'B0_NOT_B0HTML'
  | 'B0_VERSION_UNSUPPORTED'
  | 'B0_HEAD_INVALID'
  | 'B0_BODY_INVALID'
  | 'B0_ELEMENT_NOT_ALLOWED'
  | 'B0_ATTRIBUTE_NOT_ALLOWED'
  | 'B0_ATTRIBUTE_MISSING'
  | 'B0_ATTRIBUTE_INVALID'
  | 'B0_PLACEMENT'
  | 'B0_URL_NOT_ALLOWED'
  | 'B0_IMAGE_INVALID'
  | 'B0_DUPLICATE_ID'
  | 'B0_NAME_DUPLICATE'
  | 'B0_NAME_RESERVED'
  | 'B0_NAME_UNKNOWN'
  | 'B0_EXPR_SYNTAX'
  | 'B0_EXPR_TYPE'
  | 'B0_CYCLE'
  | 'B0_LIMIT'
  | 'B0_UNUSED_VALUE'
  | 'B0_DECORATIVE_IMAGE';

export interface B0Issue {
  severity: 'error' | 'warning';
  code: B0IssueCode;
  message: string;
  line: number | null;
  column: number | null;
  path: string;
}

export interface ValueDef {
  name: string;
  kind: ValueKind;
  type: ValueType;
  el: B0Element;
  initial: Value;
  /** b0-calc only. */
  expr?: Expr;
}

export interface B0Model {
  values: Map<string, ValueDef>;
  /** b0-calc names in dependency order (each after everything it reads). */
  calcOrder: string[];
}

export interface DataImage {
  el: B0Element;
  mime: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  bytes: Uint8Array;
}

export interface ValidateOptions {
  /** Origins whose /b0/v1/runtime.js the runtime line may load (the canonical one is always allowed). */
  runtimeOrigins?: readonly string[];
  /** Origins whose /media/ images `img src` may use (relative /media/ is always allowed). */
  mediaOrigins?: readonly string[];
}

export interface ValidationResult {
  ok: boolean;
  issues: B0Issue[];
  /** The `b0-doc` element (null when the document shape is wrong). */
  doc: B0Element | null;
  model: B0Model | null;
  title: string;
  description: string | null;
  images: DataImage[];
}

const MAX_PARSE_ISSUES = 20;
const MEDIA_KEY_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*\/image\/\d{4}\/\d{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:png|jpg|webp|gif)$/;
const DATA_IMAGE_RE = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/;
const HREF_RE = /^(?:https?:\/\/[^\s<>"'`\\]+|mailto:[^\s<>"'`\\]+)$/i;

// ---------------------------------------------------------------------------------------------

interface ExprRef {
  el: B0Element;
  attr: string;
  path: string;
  src: string;
  /** Series expressions may read `x`. */
  allowX: boolean;
  /** The value a `b0-calc` defines (for cycle detection). */
  calc?: string;
  parsed?: Expr;
}

class Ctx {
  issues: B0Issue[] = [];
  elements = 0;
  charts = 0;
  ids = new Map<string, string>();
  idRefs: Array<{ id: string; el: B0Element; path: string; what: string }> = [];
  exprs: ExprRef[] = [];
  values = new Map<string, ValueDef>();
  images: DataImage[] = [];
  constructor(readonly opts: ValidateOptions) {}

  issue(severity: B0Issue['severity'], code: B0IssueCode, message: string, el: B0Element | null, path: string): void {
    this.issues.push({ severity, code, message, line: el?.line ?? null, column: el?.col ?? null, path });
  }
  error(code: B0IssueCode, message: string, el: B0Element | null, path: string): void {
    this.issue('error', code, message, el, path);
  }
}

function pathOf(parentPath: string, el: B0Element, parent: B0Element | null): string {
  let seg = el.name;
  if (parent) {
    const same = childElements(parent).filter((c) => c.name === el.name);
    if (same.length > 1) seg += `[${same.indexOf(el) + 1}]`;
  }
  return parentPath ? `${parentPath} > ${seg}` : seg;
}

const NOT_ALLOWED_HINTS: Record<string, string> = {
  script: 'blog0 HTML has no JavaScript; use blog0 components and bindings for interactivity',
  style: 'blog0 HTML has no CSS; use the b0-* classes',
  link: 'blog0 HTML loads nothing from outside the file',
  iframe: 'embeds are not part of v1',
  div: 'use section, or a blog0 component',
  details: 'use b0-reveal',
  button: 'use a blog0 control (b0-slider, b0-toggle, b0-choice, b0-play)',
  input: 'use a blog0 control (b0-slider, b0-toggle, b0-choice)',
  h1: 'the article title is the page heading; start at h2',
  canvas: 'draw with inline SVG',
  foreignObject: 'not allowed inside SVG',
};

// ---------------------------------------------------------------------------------------------
// Document shape (§2)
// ---------------------------------------------------------------------------------------------

/** The runtime line to suggest in messages: the checking site's own when it has one. */
function preferredRuntimeUrl(opts: ValidateOptions): string {
  return (opts.runtimeOrigins?.[0] ?? CANONICAL_RUNTIME_ORIGIN).replace(/\/+$/, '') + RUNTIME_PATH;
}

function runtimeUrls(opts: ValidateOptions): Set<string> {
  return new Set([CANONICAL_RUNTIME_ORIGIN, ...(opts.runtimeOrigins ?? [])].map((o) => o.replace(/\/+$/, '') + RUNTIME_PATH));
}

export function validateDocument(document: B0Document, opts: ValidateOptions = {}): ValidationResult {
  const ctx = new Ctx(opts);
  for (const pe of document.parseErrors.slice(0, MAX_PARSE_ISSUES)) {
    ctx.issues.push({
      severity: 'error',
      code: 'B0_PARSE',
      message: `The HTML has a syntax error (${pe.code}). Close every tag, quote every attribute, and never self-close a non-SVG element.`,
      line: pe.line,
      column: pe.col,
      path: 'html',
    });
  }
  const html = document.html;
  let title = '';
  let description: string | null = null;
  if (!document.hasDoctype) ctx.error('B0_NOT_B0HTML', 'The file must start with <!doctype html>', html, 'html');
  for (const a of html.attrs) {
    if (a.name !== 'lang') ctx.error('B0_ATTRIBUTE_NOT_ALLOWED', `<html> may carry only lang, not ${a.name}`, html, 'html');
  }
  const head = childElements(html).find((c) => c.name === 'head') ?? null;
  const body = childElements(html).find((c) => c.name === 'body') ?? null;

  // head
  const seen = new Set<string>();
  const once = (key: string, el: B0Element): boolean => {
    if (seen.has(key)) {
      ctx.error('B0_HEAD_INVALID', `<head> has more than one ${key}`, el, 'head');
      return false;
    }
    seen.add(key);
    return true;
  };
  const allowedRuntimes = runtimeUrls(opts);
  for (const el of head ? childElements(head) : []) {
    const p = `head > ${el.name}`;
    const names = el.attrs.map((a) => a.name).sort().join(',');
    if (el.name === 'meta' && hasAttr(el, 'charset')) {
      if (names !== 'charset' || (attr(el, 'charset') ?? '').toLowerCase() !== 'utf-8') ctx.error('B0_HEAD_INVALID', 'Write exactly <meta charset="utf-8">', el, p);
      once('meta charset', el);
    } else if (el.name === 'meta' && attr(el, 'name') === 'viewport') {
      if (names !== 'content,name') ctx.error('B0_HEAD_INVALID', 'The viewport meta takes only name and content', el, p);
      once('meta viewport', el);
    } else if (el.name === 'meta' && attr(el, 'name') === 'description') {
      if (names !== 'content,name') ctx.error('B0_HEAD_INVALID', 'The description meta takes only name and content', el, p);
      const content = attr(el, 'content') ?? '';
      if (content.length > LIMITS.description) ctx.error('B0_LIMIT', `The description is at most ${LIMITS.description} characters`, el, p);
      if (once('meta description', el)) description = content.trim() || null;
    } else if (el.name === 'title') {
      if (el.attrs.length || childElements(el).length) ctx.error('B0_HEAD_INVALID', '<title> holds text only', el, p);
      const t = textContent(el).trim();
      if (t.length > LIMITS.title) ctx.error('B0_LIMIT', `The title is at most ${LIMITS.title} characters`, el, p);
      if (once('title', el)) title = t;
    } else if (el.name === 'script') {
      const src = attr(el, 'src') ?? '';
      if (names !== 'defer,src' || el.children.some((c) => !isBlank(c)) || !allowedRuntimes.has(src)) {
        ctx.error('B0_HEAD_INVALID', `The only script allowed is the runtime line: <script src="${preferredRuntimeUrl(opts)}" defer></script>`, el, p);
      }
      once('runtime script', el);
    } else {
      ctx.error('B0_HEAD_INVALID', `<${el.name}> is not allowed in <head>; only charset, viewport, description, title and the runtime line`, el, p);
    }
  }
  if (!seen.has('meta charset')) ctx.error('B0_HEAD_INVALID', '<head> needs <meta charset="utf-8">', head, 'head');
  if (!seen.has('runtime script')) {
    ctx.error('B0_HEAD_INVALID', `<head> needs the runtime line: <script src="${preferredRuntimeUrl(opts)}" defer></script>`, head, 'head');
  }

  // body
  let doc: B0Element | null = null;
  if (body) {
    if (body.attrs.length) ctx.error('B0_BODY_INVALID', '<body> takes no attributes', body, 'body');
    for (const c of body.children) {
      if (c.type === 'text') {
        if (c.value.trim() !== '') ctx.error('B0_BODY_INVALID', 'Text must go inside <b0-doc>, not directly in <body>', body, 'body');
        continue;
      }
      if (c.name === 'b0-doc' && c.ns === 'html' && !doc) doc = c;
      else ctx.error('B0_BODY_INVALID', `<body> may contain only one <b0-doc>; found <${c.name}>`, c, `body > ${c.name}`);
    }
  }
  if (!doc) {
    ctx.error('B0_NOT_B0HTML', 'No <b0-doc version="1"> found in <body>', body ?? html, 'body');
    return finish(ctx, null, null, title, description);
  }
  const version = attr(doc, 'version');
  if (version !== '1') {
    ctx.error('B0_VERSION_UNSUPPORTED', version === null ? '<b0-doc> needs version="1"' : `Version "${version}" is not supported; this blog0 understands version="1"`, doc, 'b0-doc');
    return finish(ctx, doc, null, title, description);
  }
  const model = validateContentInto(ctx, doc);
  return finish(ctx, doc, model, title, description);
}

/** Validates a `b0-doc` element alone (the runtime on blog0 pages; tests). */
export function validateContent(doc: B0Element, opts: ValidateOptions = {}): { issues: B0Issue[]; model: B0Model; images: DataImage[] } {
  const ctx = new Ctx(opts);
  const model = validateContentInto(ctx, doc);
  return { issues: ctx.issues, model, images: ctx.images };
}

function finish(ctx: Ctx, doc: B0Element | null, model: B0Model | null, title: string, description: string | null): ValidationResult {
  return {
    ok: !ctx.issues.some((i) => i.severity === 'error'),
    issues: ctx.issues,
    doc,
    model,
    title,
    description,
    images: ctx.images,
  };
}

// ---------------------------------------------------------------------------------------------
// Content (§3–§11)
// ---------------------------------------------------------------------------------------------

function validateContentInto(ctx: Ctx, doc: B0Element): B0Model {
  const docDef = COMPONENTS['b0-doc'];
  checkComponentAttrs(ctx, doc, docDef, 'b0-doc');
  for (const c of doc.children) visit(ctx, c, doc, 'b0-doc', 1, new Set(['b0-doc']));
  // id references
  for (const ref of ctx.idRefs) {
    if (!ctx.ids.has(ref.id)) ctx.error('B0_ATTRIBUTE_INVALID', `${ref.what} points at #${ref.id}, but no element has id="${ref.id}"`, ref.el, ref.path);
  }
  return buildModel(ctx);
}

function visit(ctx: Ctx, node: B0Element['children'][number], parent: B0Element, parentPath: string, depth: number, components: Set<string>): void {
  if (node.type === 'text') return;
  const el = node;
  const path = pathOf(parentPath, el, parent);
  ctx.elements++;
  if (ctx.elements === LIMITS.elements + 1) ctx.error('B0_LIMIT', `The document has more than ${LIMITS.elements} elements`, el, path);
  if (depth > LIMITS.depth) {
    ctx.error('B0_LIMIT', `Elements are nested more than ${LIMITS.depth} levels deep`, el, path);
    return;
  }

  if (el.ns === 'svg') {
    visitSvg(ctx, el, parent, path, depth, components);
    return;
  }
  if (el.ns !== 'html') {
    ctx.error('B0_ELEMENT_NOT_ALLOWED', `<${el.name}> is not allowed`, el, path);
    return;
  }

  const def = COMPONENTS[el.name];
  if (def) {
    visitComponent(ctx, el, def, parent, path, depth, components);
    return;
  }
  const own = HTML_ELEMENTS[el.name];
  if (!own) {
    const hint = NOT_ALLOWED_HINTS[el.name];
    const isB0 = el.name.startsWith('b0-');
    ctx.error('B0_ELEMENT_NOT_ALLOWED', `<${el.name}> is not allowed${isB0 ? ' — there is no such blog0 component' : ''}${hint ? ` (${hint})` : ''}`, el, path);
    return;
  }
  checkHtmlAttrs(ctx, el, own, path);
  if (el.name === 'a') checkHref(ctx, el, path);
  if (el.name === 'img') checkImage(ctx, el, path);
  for (const c of el.children) visit(ctx, c, el, path, depth + 1, components);
}

// ---------------------------------------------------------------------------------------------
// Attributes
// ---------------------------------------------------------------------------------------------

function attrNotAllowed(ctx: Ctx, el: B0Element, name: string, path: string): void {
  let hint = '';
  if (/^on/i.test(name)) hint = ' — event handlers (JavaScript) are never allowed';
  else if (name === 'style') hint = ' — blog0 HTML has no CSS; use the b0-* classes';
  else if (name.startsWith('data-') && !name.startsWith('data-b0-')) hint = ' — only the data-b0-* bindings are allowed';
  else if (name.startsWith('data-b0-')) hint = ' here';
  ctx.error('B0_ATTRIBUTE_NOT_ALLOWED', `<${el.name}> may not have the attribute ${name}${hint}`, el, path);
}

function checkId(ctx: Ctx, el: B0Element, value: string, path: string): void {
  const prev = ctx.ids.get(value);
  if (prev) ctx.error('B0_DUPLICATE_ID', `id="${value}" is used twice (also at ${prev})`, el, path);
  else ctx.ids.set(value, path);
}

function checkClasses(ctx: Ctx, el: B0Element, value: string, path: string, attrName = 'class'): string[] {
  const tokens = value.split(/\s+/).filter(Boolean);
  for (const t of tokens) {
    const def = CLASSES[t];
    if (!def) ctx.error('B0_ATTRIBUTE_INVALID', `${attrName}: "${t}" is not a blog0 class`, el, path);
    else if (!classAllowedOn(def, el)) ctx.error('B0_ATTRIBUTE_INVALID', `${attrName}: "${t}" cannot be used on <${el.name}>`, el, path);
  }
  return tokens;
}

function checkRule(ctx: Ctx, el: B0Element, name: string, value: string, rule: (v: string) => string | null, path: string): void {
  const problem = rule(value);
  if (problem) ctx.error('B0_ATTRIBUTE_INVALID', `${name}="${value.length > 60 ? value.slice(0, 57) + '…' : value}" on <${el.name}>: ${problem}`, el, path);
}

/** Binding attributes common to HTML elements, components and SVG. Returns true when handled. */
function checkBinding(ctx: Ctx, el: B0Element, name: string, value: string, path: string, allowWhen: boolean): boolean {
  if (name === 'data-b0-when') {
    if (!allowWhen) attrNotAllowed(ctx, el, name, path);
    else addExpr(ctx, el, name, value, path);
    return true;
  }
  if (name === 'data-b0-class') {
    const pairs = value.split(';').map((p) => p.trim()).filter(Boolean);
    if (pairs.length < 1 || pairs.length > 6) {
      ctx.error('B0_ATTRIBUTE_INVALID', 'data-b0-class takes 1–6 "class: expression" pairs separated by ;', el, path);
      return true;
    }
    for (const pair of pairs) {
      const i = pair.indexOf(':');
      if (i < 0) {
        ctx.error('B0_ATTRIBUTE_INVALID', `data-b0-class: "${pair}" must look like "b0-hl: n > 3"`, el, path);
        continue;
      }
      const cls = pair.slice(0, i).trim();
      if (/\s/.test(cls)) ctx.error('B0_ATTRIBUTE_INVALID', 'data-b0-class: one class per pair', el, path);
      else checkClasses(ctx, el, cls, path, 'data-b0-class');
      addExpr(ctx, el, name, pair.slice(i + 1).trim(), path);
    }
    return true;
  }
  return false;
}

function checkHtmlAttrs(ctx: Ctx, el: B0Element, own: Record<string, (v: string) => string | null>, path: string): void {
  for (const { name, value } of el.attrs) {
    if (name === 'id') {
      checkRule(ctx, el, name, value, HTML_GLOBAL_ATTRS.id, path);
      checkId(ctx, el, value, path);
    } else if (name === 'class') checkClasses(ctx, el, value, path);
    else if (name === 'aria-describedby') {
      for (const id of value.split(/\s+/).filter(Boolean)) ctx.idRefs.push({ id, el, path, what: 'aria-describedby' });
    } else if (HTML_GLOBAL_ATTRS[name]) checkRule(ctx, el, name, value, HTML_GLOBAL_ATTRS[name], path);
    else if (own[name]) checkRule(ctx, el, name, value, own[name], path);
    else if (checkBinding(ctx, el, name, value, path, true)) continue;
    else if ((name === 'data-b0-text' || name === 'data-b0-format') && el.name === 'span') checkTextBinding(ctx, el, name, value, path);
    else attrNotAllowed(ctx, el, name, path);
  }
}

function checkTextBinding(ctx: Ctx, el: B0Element, name: string, value: string, path: string): void {
  if (name === 'data-b0-text') addExpr(ctx, el, name, value, path);
  else {
    if (!hasAttr(el, 'data-b0-text')) ctx.error('B0_ATTRIBUTE_INVALID', 'data-b0-format needs data-b0-text on the same element', el, path);
    if (!parseFormat(value)) ctx.error('B0_ATTRIBUTE_INVALID', `data-b0-format="${value}" is not a format (number, number:N, int, percent, percent:N, currency:XXX, currency:XXX:N, compact)`, el, path);
  }
}

function checkHref(ctx: Ctx, el: B0Element, path: string): void {
  const href = attr(el, 'href');
  if (href === null) return;
  if (href.startsWith('#')) {
    const id = href.slice(1);
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(id)) ctx.error('B0_URL_NOT_ALLOWED', `href="${href}" is not a valid #id`, el, path);
    else ctx.idRefs.push({ id, el, path, what: 'The link' });
    return;
  }
  if (!HREF_RE.test(href)) {
    ctx.error('B0_URL_NOT_ALLOWED', `href="${href.slice(0, 60)}" is not allowed; links may only be https:, http:, mailto: or #id`, el, path);
  }
}

function base64Bytes(b64: string): Uint8Array | null {
  try {
    const bin = atob(b64.replace(/\s+/g, ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function sniffImage(b: Uint8Array): DataImage['mime'] | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif';
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

function checkImage(ctx: Ctx, el: B0Element, path: string): void {
  const src = attr(el, 'src');
  if (src === null) ctx.error('B0_ATTRIBUTE_MISSING', '<img> needs src', el, path);
  else {
    const data = DATA_IMAGE_RE.exec(src);
    if (data) {
      const declared = `image/${data[1]}` as DataImage['mime'];
      const bytes = base64Bytes(data[2]);
      if (!bytes) ctx.error('B0_IMAGE_INVALID', 'The embedded image is not valid base64', el, path);
      else if (bytes.length > LIMITS.imageBytes) ctx.error('B0_IMAGE_INVALID', `The embedded image is ${(bytes.length / 1048576).toFixed(1)} MB; the limit is 2 MB`, el, path);
      else if (sniffImage(bytes) !== declared) ctx.error('B0_IMAGE_INVALID', `The embedded image's bytes are not ${declared}`, el, path);
      else ctx.images.push({ el, mime: declared, bytes });
    } else if (!isMediaUrl(src, ctx.opts)) {
      ctx.error(
        'B0_URL_NOT_ALLOWED',
        src.startsWith('data:')
          ? 'Embedded images must be data:image/png, jpeg, webp or gif in base64'
          : `src="${src.slice(0, 60)}" is not allowed; embed the image as a data: URL (images from other sites and relative paths are not allowed)`,
        el,
        path,
      );
    }
  }
  const alt = attr(el, 'alt');
  if (alt === null) ctx.error('B0_ATTRIBUTE_MISSING', '<img> needs alt text (alt="" only for pure decoration)', el, path);
  else if (alt.trim() === '') ctx.issue('warning', 'B0_DECORATIVE_IMAGE', 'alt="" marks the image as decorative; confirm it carries no information', el, path);
}

function isMediaUrl(src: string, opts: ValidateOptions): boolean {
  let key: string | null = null;
  if (src.startsWith('/media/')) key = src.slice(7);
  else {
    for (const origin of opts.mediaOrigins ?? []) {
      const prefix = origin.replace(/\/+$/, '') + '/media/';
      if (src.startsWith(prefix)) key = src.slice(prefix.length);
    }
  }
  return key !== null && key.length <= 160 && MEDIA_KEY_RE.test(key);
}

// ---------------------------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------------------------

function checkComponentAttrs(ctx: Ctx, el: B0Element, def: ComponentDef, path: string): void {
  for (const { name, value } of el.attrs) {
    const kind = def.attrs[name];
    if (name === 'id') {
      checkRule(ctx, el, name, value, HTML_GLOBAL_ATTRS.id, path);
      checkId(ctx, el, value, path);
      continue;
    }
    if (name === 'class') {
      checkClasses(ctx, el, value, path);
      continue;
    }
    if (!kind) {
      if (!checkBinding(ctx, el, name, value, path, def.when)) attrNotAllowed(ctx, el, name, path);
      continue;
    }
    switch (kind.k) {
      case 'rule':
        checkRule(ctx, el, name, value, kind.rule, path);
        break;
      case 'label':
        if (value.trim() === '') ctx.error('B0_ATTRIBUTE_INVALID', `${name} on <${el.name}> must not be empty`, el, path);
        else if (value.length > kind.max) ctx.error('B0_LIMIT', `${name} on <${el.name}> is at most ${kind.max} characters (this has ${value.length})`, el, path);
        break;
      case 'name':
        break; // handled by defineValue
      case 'expr':
        addExpr(ctx, el, name, value, path, el.name === 'b0-series' && name === 'expr');
        break;
      case 'format':
        if (!parseFormat(value)) ctx.error('B0_ATTRIBUTE_INVALID', `${name}="${value}" is not a format (number, number:N, int, percent, percent:N, currency:XXX, currency:XXX:N, compact)`, el, path);
        break;
      case 'columns':
        break; // checked by checkChart
    }
  }
  for (const req of def.required) {
    if (!hasAttr(el, req)) ctx.error('B0_ATTRIBUTE_MISSING', `<${el.name}> needs ${req}="…"`, el, path);
  }
}

function num(el: B0Element, name: string, fallback: number): number {
  const v = attr(el, name);
  if (v === null || v.trim() === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function defineValue(ctx: Ctx, el: B0Element, kind: ValueKind, path: string, extra: Partial<ValueDef> & { type: ValueType; initial: Value }): void {
  const name = attr(el, 'name');
  if (name === null) return; // optional for tabs/steps; required ones are reported as missing
  if (!NAME_RE.test(name)) {
    ctx.error('B0_ATTRIBUTE_INVALID', `name="${name}": names are lowercase letters, digits and _, starting with a letter (≤ 32)`, el, path);
    return;
  }
  if (RESERVED_NAMES.has(name)) {
    ctx.error('B0_NAME_RESERVED', `"${name}" is a reserved word and cannot be a name`, el, path);
    return;
  }
  if (ctx.values.has(name)) {
    ctx.error('B0_NAME_DUPLICATE', `The name "${name}" is defined twice`, el, path);
    return;
  }
  if (ctx.values.size === LIMITS.values) ctx.error('B0_LIMIT', `At most ${LIMITS.values} named values`, el, path);
  ctx.values.set(name, { name, kind, el, ...extra });
}

function significantChildren(el: B0Element, ctx: Ctx, path: string): B0Element[] {
  for (const c of el.children) {
    if (c.type === 'text' && c.value.trim() !== '') {
      ctx.error('B0_PLACEMENT', `Text cannot go directly inside <${el.name}>; put it inside one of its parts`, el, path);
      break;
    }
  }
  return childElements(el);
}

function visitComponent(ctx: Ctx, el: B0Element, def: ComponentDef, parent: B0Element, path: string, depth: number, components: Set<string>): void {
  const name = el.name;
  if (name === 'b0-doc') {
    ctx.error('B0_PLACEMENT', 'There is only one <b0-doc>, directly in <body>', el, path);
    return;
  }
  if (def.parent && !def.parent.includes(parent.name)) {
    ctx.error('B0_PLACEMENT', `<${name}> must be directly inside <${def.parent.join('> or <')}>`, el, path);
    return;
  }
  if (NO_SELF_NESTING.has(name) && components.has(name)) {
    ctx.error('B0_PLACEMENT', `<${name}> cannot be inside another <${name}>`, el, path);
    return;
  }
  if (components.has('b0-hotspot')) {
    ctx.error('B0_PLACEMENT', `<b0-hotspot> holds plain content only; <${name}> is not allowed there`, el, path);
    return;
  }
  checkComponentAttrs(ctx, el, def, path);

  const inner = new Set(components);
  inner.add(name);

  if (def.empty) {
    if (el.children.some((c) => !isBlank(c))) ctx.error('B0_PLACEMENT', `<${name}> is empty; write <${name} …></${name}> with nothing inside`, el, path);
  } else if (def.textOnly) {
    if (childElements(el).length) ctx.error('B0_PLACEMENT', `<${name}> holds plain text only`, el, path);
  } else if (def.inlineOnly) {
    for (const c of childElements(el)) {
      if (c.ns !== 'html' || !HTML_INLINE.has(c.name)) ctx.error('B0_PLACEMENT', `<${name}> holds inline text only; <${c.name}> is not allowed there`, c, pathOf(path, c, el));
    }
  }

  switch (name) {
    case 'b0-slider': {
      const min = num(el, 'min', NaN);
      const max = num(el, 'max', NaN);
      const step = num(el, 'step', (max - min) / 100);
      const value = num(el, 'value', min);
      if (Number.isFinite(min) && Number.isFinite(max) && !(min < max)) ctx.error('B0_ATTRIBUTE_INVALID', 'min must be smaller than max', el, path);
      if (!(step > 0)) ctx.error('B0_ATTRIBUTE_INVALID', 'step must be greater than 0', el, path);
      if (Number.isFinite(min) && Number.isFinite(max) && (value < min || value > max)) ctx.error('B0_ATTRIBUTE_INVALID', `value must be between min (${min}) and max (${max})`, el, path);
      defineValue(ctx, el, 'slider', path, { type: 'number', initial: value });
      break;
    }
    case 'b0-toggle':
      defineValue(ctx, el, 'toggle', path, { type: 'number', initial: attr(el, 'value') === 'on' ? 1 : 0 });
      break;
    case 'b0-play': {
      const from = num(el, 'from', 0);
      const to = num(el, 'to', 1);
      if (from === to) ctx.error('B0_ATTRIBUTE_INVALID', 'from and to must differ', el, path);
      defineValue(ctx, el, 'play', path, { type: 'number', initial: from });
      break;
    }
    case 'b0-calc':
      defineValue(ctx, el, 'calc', path, { type: 'number', initial: NaN });
      break;
    case 'b0-choice': {
      const options = significantChildren(el, ctx, path);
      const values: string[] = [];
      for (const o of options) {
        const op = pathOf(path, o, el);
        if (o.name !== 'b0-option') {
          ctx.error('B0_PLACEMENT', `<b0-choice> holds only <b0-option>; found <${o.name}>`, o, op);
          continue;
        }
        visitComponent(ctx, o, COMPONENTS['b0-option'], el, op, depth + 1, inner);
        const v = attr(o, 'value');
        if (v !== null) {
          if (values.includes(v)) ctx.error('B0_ATTRIBUTE_INVALID', `Two options share value="${v}"`, o, op);
          values.push(v);
        }
        const text = textContent(o).trim();
        if (text === '') ctx.error('B0_ATTRIBUTE_INVALID', '<b0-option> needs visible text', o, op);
        else if (text.length > LIMITS.optionText) ctx.error('B0_LIMIT', `Option text is at most ${LIMITS.optionText} characters`, o, op);
      }
      const n = options.filter((o) => o.name === 'b0-option').length;
      if (n < 2 || n > 8) ctx.error('B0_PLACEMENT', `<b0-choice> needs 2–8 <b0-option>, not ${n}`, el, path);
      const initial = attr(el, 'value') ?? values[0] ?? '';
      if (attr(el, 'value') !== null && !values.includes(initial)) ctx.error('B0_ATTRIBUTE_INVALID', `value="${initial}" is not one of the option values`, el, path);
      defineValue(ctx, el, 'choice', path, { type: 'text', initial });
      return;
    }
    case 'b0-tabs': {
      const tabs = significantChildren(el, ctx, path);
      for (const t of tabs) {
        if (t.name !== 'b0-tab') ctx.error('B0_PLACEMENT', `<b0-tabs> holds only <b0-tab>; found <${t.name}>`, t, pathOf(path, t, el));
      }
      const n = tabs.filter((t) => t.name === 'b0-tab').length;
      if (n < 2 || n > 8) ctx.error('B0_PLACEMENT', `<b0-tabs> needs 2–8 <b0-tab>, not ${n}`, el, path);
      const value = num(el, 'value', 1);
      if (value > n && n >= 2) ctx.error('B0_ATTRIBUTE_INVALID', `value="${value}" but there are only ${n} tabs`, el, path);
      defineValue(ctx, el, 'tabs', path, { type: 'number', initial: value });
      break;
    }
    case 'b0-compare': {
      const sides = significantChildren(el, ctx, path);
      for (const s of sides) {
        if (s.name !== 'b0-side') ctx.error('B0_PLACEMENT', `<b0-compare> holds only <b0-side>; found <${s.name}>`, s, pathOf(path, s, el));
      }
      if (sides.filter((s) => s.name === 'b0-side').length !== 2) ctx.error('B0_PLACEMENT', '<b0-compare> needs exactly 2 <b0-side>', el, path);
      break;
    }
    case 'b0-steps': {
      const kids = significantChildren(el, ctx, path);
      kids.forEach((k, i) => {
        if (k.name === 'b0-stage' && i !== 0) ctx.error('B0_PLACEMENT', '<b0-stage> must be the first child of <b0-steps>', k, pathOf(path, k, el));
        else if (k.name !== 'b0-stage' && k.name !== 'b0-step') ctx.error('B0_PLACEMENT', `<b0-steps> holds only <b0-stage> and <b0-step>; found <${k.name}>`, k, pathOf(path, k, el));
      });
      const n = kids.filter((k) => k.name === 'b0-step').length;
      if (n < 2 || n > 30) ctx.error('B0_PLACEMENT', `<b0-steps> needs 2–30 <b0-step>, not ${n}`, el, path);
      const value = num(el, 'value', 1);
      if (value > n && n >= 2) ctx.error('B0_ATTRIBUTE_INVALID', `value="${value}" but there are only ${n} steps`, el, path);
      defineValue(ctx, el, 'steps', path, { type: 'number', initial: value });
      break;
    }
    case 'b0-quiz': {
      const kids = significantChildren(el, ctx, path);
      const answers = kids.filter((k) => k.name === 'b0-answer');
      kids.forEach((k, i) => {
        if (k.name === 'b0-prompt' && i !== 0) ctx.error('B0_PLACEMENT', '<b0-prompt> must come first in <b0-quiz>', k, pathOf(path, k, el));
        else if (k.name !== 'b0-prompt' && k.name !== 'b0-answer') ctx.error('B0_PLACEMENT', `<b0-quiz> holds only <b0-prompt> and <b0-answer>; found <${k.name}>`, k, pathOf(path, k, el));
      });
      if (kids.filter((k) => k.name === 'b0-prompt').length !== 1) ctx.error('B0_PLACEMENT', '<b0-quiz> needs exactly one <b0-prompt>, first', el, path);
      if (answers.length < 2 || answers.length > 6) ctx.error('B0_PLACEMENT', `<b0-quiz> needs 2–6 <b0-answer>, not ${answers.length}`, el, path);
      const correct = answers.filter((a) => hasAttr(a, 'correct')).length;
      const multiple = hasAttr(el, 'multiple');
      if (correct === 0) ctx.error('B0_PLACEMENT', 'Mark at least one <b0-answer> as correct', el, path);
      else if (!multiple && correct > 1) ctx.error('B0_PLACEMENT', `${correct} answers are marked correct; add "multiple" to <b0-quiz>, or mark only one`, el, path);
      break;
    }
    case 'b0-chart':
      checkChart(ctx, el, path);
      break;
    case 'b0-hotspots': {
      const kids = significantChildren(el, ctx, path);
      const first = kids[0];
      if (!first || !(first.name === 'img' || (first.name === 'svg' && first.ns === 'svg'))) ctx.error('B0_PLACEMENT', '<b0-hotspots> starts with one <img> or <svg>', el, path);
      kids.slice(1).forEach((k, i) => {
        if (k.name === 'figcaption' && i === 0) return;
        if (k.name !== 'b0-hotspot') ctx.error('B0_PLACEMENT', `After the picture, <b0-hotspots> holds an optional <figcaption> then <b0-hotspot> only; found <${k.name}>`, k, pathOf(path, k, el));
      });
      const n = kids.filter((k) => k.name === 'b0-hotspot').length;
      if (n < 1 || n > 20) ctx.error('B0_PLACEMENT', `<b0-hotspots> needs 1–20 <b0-hotspot>, not ${n}`, el, path);
      break;
    }
  }

  if (def.empty || def.textOnly) return;
  for (const c of el.children) visit(ctx, c, el, path, depth + 1, inner);
}

function checkChart(ctx: Ctx, el: B0Element, path: string): void {
  ctx.charts++;
  if (ctx.charts === LIMITS.charts + 1) ctx.error('B0_LIMIT', `At most ${LIMITS.charts} charts`, el, path);
  const kids = significantChildren(el, ctx, path);
  const series = kids.filter((k) => k.name === 'b0-series');
  const data = kids.filter((k) => k.name === 'b0-data');
  const marks = kids.filter((k) => k.name === 'b0-mark');
  for (const k of kids) {
    if (k.name !== 'b0-series' && k.name !== 'b0-data' && k.name !== 'b0-mark') ctx.error('B0_PLACEMENT', `<b0-chart> holds only <b0-series>, <b0-data> and <b0-mark>; found <${k.name}>`, k, pathOf(path, k, el));
  }
  if (marks.length > 6) ctx.error('B0_PLACEMENT', 'At most 6 <b0-mark> per chart', el, path);
  if (data.length && series.length) ctx.error('B0_PLACEMENT', 'A chart uses either <b0-series> or one <b0-data>, not both', el, path);
  else if (data.length > 1) ctx.error('B0_PLACEMENT', 'A chart takes one <b0-data>', el, path);
  else if (!data.length && (series.length < 1 || series.length > 6)) ctx.error('B0_PLACEMENT', `<b0-chart> needs 1–6 <b0-series> (or one <b0-data>), not ${series.length}`, el, path);

  if (data.length === 1) {
    const dp = pathOf(path, data[0], el);
    const table = parseCsv(textContent(data[0]), attr(el, 'type') === 'bar' ? attr(el, 'x') : null);
    if (typeof table === 'string') {
      ctx.error('B0_ATTRIBUTE_INVALID', `<b0-data>: ${table}`, data[0], dp);
    } else {
      if (table.rows.length > LIMITS.csvRows) ctx.error('B0_LIMIT', `<b0-data> has ${table.rows.length} rows; the limit is ${LIMITS.csvRows}`, data[0], dp);
      if (table.columns.length > LIMITS.csvColumns) ctx.error('B0_LIMIT', `<b0-data> has ${table.columns.length} columns; the limit is ${LIMITS.csvColumns}`, data[0], dp);
      const x = attr(el, 'x');
      const y = (attr(el, 'y') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      if (x === null) ctx.error('B0_ATTRIBUTE_MISSING', 'A chart with <b0-data> needs x="column"', el, path);
      else if (!table.columns.includes(x)) ctx.error('B0_ATTRIBUTE_INVALID', `x="${x}" is not a column of <b0-data> (${table.columns.join(', ')})`, el, path);
      if (y.length < 1 || y.length > 6) ctx.error('B0_ATTRIBUTE_INVALID', 'y lists 1–6 columns, comma-separated', el, path);
      for (const c of y) if (!table.columns.includes(c)) ctx.error('B0_ATTRIBUTE_INVALID', `y column "${c}" is not in <b0-data>`, el, path);
      const yLabels = attr(el, 'y-labels');
      if (yLabels !== null) {
        const names = yLabels.split(',').map((n) => n.trim());
        if (names.length !== y.length || names.some((n) => n === '' || n.length > LIMITS.dataLabel)) {
          ctx.error('B0_ATTRIBUTE_INVALID', `y-labels lists one name per y column (${y.length}), comma-separated, each 1–${LIMITS.dataLabel} characters`, el, path);
        }
      }
      if (table.labels && marks.length) ctx.error('B0_PLACEMENT', '<b0-mark> is not available on a bar chart by category (text labels in the x column)', el, path);
    }
  } else {
    for (const a of ['x', 'y', 'y-labels']) if (hasAttr(el, a)) ctx.error('B0_ATTRIBUTE_NOT_ALLOWED', `${a}="…" on <b0-chart> is only for charts with <b0-data>`, el, path);
  }
}

export interface CsvTable {
  columns: string[];
  /** Numbers by row; a text label column holds NaN here. */
  rows: number[][];
  /** The label column's cells when `labelColumn` holds text (a bar chart by category), else null. */
  labels: string[] | null;
}

/**
 * Parses a b0-data table. Every cell is a number, except that `labelColumn` (a bar chart's x
 * column) may hold text labels: plain text without commas, at most LIMITS.dataLabel characters.
 */
export function parseCsv(text: string, labelColumn: string | null = null): CsvTable | string {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '');
  if (lines.length < 2) return 'needs a header row and at least one data row';
  const columns = lines[0].split(',').map((c) => c.trim());
  for (const c of columns) if (!NAME_RE.test(c)) return `column name "${c}" must be lowercase letters, digits and _, starting with a letter`;
  if (new Set(columns).size !== columns.length) return 'column names must be unique';
  const labelAt = labelColumn === null ? -1 : columns.indexOf(labelColumn);
  const cellRows: string[][] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split(',').map((c) => c.trim());
    if (cells.length !== columns.length) return `row ${i + 1} has ${cells.length} cells; the header has ${columns.length}`;
    cellRows.push(cells);
  }
  const isNum = (c: string) => c !== '' && Number.isFinite(Number(c));
  const textLabels = labelAt >= 0 && cellRows.some((r) => !isNum(r[labelAt]));
  const rows: number[][] = [];
  for (let i = 0; i < cellRows.length; i++) {
    const cells = cellRows[i];
    for (let j = 0; j < cells.length; j++) {
      if (j === labelAt && textLabels) {
        if (cells[j] === '') return `row ${i + 2} has an empty label in column "${columns[j]}"`;
        if (cells[j].length > LIMITS.dataLabel) return `row ${i + 2}: the label "${cells[j].slice(0, 20)}…" is longer than ${LIMITS.dataLabel} characters`;
      } else if (!isNum(cells[j])) {
        return `row ${i + 2}, column "${columns[j]}": "${cells[j].slice(0, 30)}" is not a number (text labels are allowed only in the x column of a bar chart)`;
      }
    }
    rows.push(cells.map((c, j) => (j === labelAt && textLabels ? NaN : Number(c))));
  }
  return { columns, rows, labels: textLabels ? cellRows.map((r) => r[labelAt]) : null };
}

// ---------------------------------------------------------------------------------------------
// SVG
// ---------------------------------------------------------------------------------------------

function visitSvg(ctx: Ctx, el: B0Element, parent: B0Element, path: string, depth: number, components: Set<string>): void {
  if (!SVG_ELEMENTS.has(el.name)) {
    const hint = el.name.startsWith('b0-') ? ' — blog0 components do not render inside SVG; use data-b0-text on a <tspan>' : NOT_ALLOWED_HINTS[el.name] ? ` (${NOT_ALLOWED_HINTS[el.name]})` : '';
    ctx.error('B0_ELEMENT_NOT_ALLOWED', `<${el.name}> is not allowed inside SVG${hint}`, el, path);
    return;
  }
  const outer = el.name === 'svg' && parent.ns !== 'svg';
  if (el.name === 'svg' && !outer) {
    ctx.error('B0_PLACEMENT', 'An <svg> cannot be nested inside another <svg>; use <g>', el, path);
    return;
  }
  for (const { name, value } of el.attrs) {
    if (name === 'id') {
      checkRule(ctx, el, name, value, SVG_ATTRS.id, path);
      checkId(ctx, el, value, path);
      continue;
    }
    if (name === 'class') {
      checkClasses(ctx, el, value, path);
      continue;
    }
    if ((name === 'role' || name === 'aria-label') && !outer) {
      attrNotAllowed(ctx, el, name, path);
      continue;
    }
    if (name === 'href') {
      if (el.name !== 'use') attrNotAllowed(ctx, el, name, path);
      else {
        checkRule(ctx, el, name, value, SVG_ATTRS.href, path);
        if (value.startsWith('#')) ctx.idRefs.push({ id: value.slice(1), el, path, what: '<use href>' });
      }
      continue;
    }
    const rule = SVG_ATTRS[name];
    if (rule) {
      checkRule(ctx, el, name, value, rule, path);
      const ref = /^url\(#([a-z][a-z0-9-]*)\)$/.exec(value);
      if (ref) ctx.idRefs.push({ id: ref[1], el, path, what: name });
      continue;
    }
    if (checkBinding(ctx, el, name, value, path, true)) continue;
    if (name === 'data-b0-text' || name === 'data-b0-format') {
      if (el.name !== 'text' && el.name !== 'tspan') attrNotAllowed(ctx, el, name, path);
      else checkTextBinding(ctx, el, name, value, path);
      continue;
    }
    if (name.startsWith(BIND_PREFIX)) {
      const target = name.slice(BIND_PREFIX.length);
      if (!(BINDABLE_SVG_ATTRS as readonly string[]).includes(target)) {
        ctx.error('B0_ATTRIBUTE_NOT_ALLOWED', `${name}: "${target}" cannot be bound (bindable: ${BINDABLE_SVG_ATTRS.join(' ')})`, el, path);
      } else addExpr(ctx, el, name, value, path);
      continue;
    }
    if ((TRANSFORM_BINDINGS as readonly string[]).includes(name)) {
      if (hasAttr(el, 'transform')) ctx.error('B0_ATTRIBUTE_INVALID', `${name} cannot be combined with a static transform; wrap the element in a <g>`, el, path);
      const parts = splitTopLevel(value);
      const want = name === 'data-b0-translate' || name === 'data-b0-origin' ? 2 : 1;
      if (parts.length !== want) ctx.error('B0_ATTRIBUTE_INVALID', `${name} takes ${want === 2 ? 'two expressions: "ex, ey"' : 'one expression'}`, el, path);
      else for (const p of parts) addExpr(ctx, el, name, p, path);
      continue;
    }
    attrNotAllowed(ctx, el, name, path);
  }
  if (outer) {
    if (!hasAttr(el, 'viewBox')) ctx.error('B0_ATTRIBUTE_MISSING', '<svg> needs viewBox="min-x min-y width height"', el, path);
    const hidden = attr(el, 'aria-hidden') === 'true';
    if (!hidden && (attr(el, 'role') !== 'img' || !(attr(el, 'aria-label') ?? '').trim())) {
      ctx.error('B0_ATTRIBUTE_MISSING', '<svg> needs role="img" and an aria-label describing the picture (or aria-hidden="true" if decorative)', el, path);
    }
  }
  if (!SVG_TEXT_ELEMENTS.has(el.name) && el.children.some((c) => c.type === 'text' && c.value.trim() !== '')) {
    ctx.error('B0_PLACEMENT', `Text inside SVG goes in <text> or <tspan>, not <${el.name}>`, el, path);
  }
  for (const c of el.children) visit(ctx, c, el, path, depth + 1, components);
}

// ---------------------------------------------------------------------------------------------
// Expressions and the value model
// ---------------------------------------------------------------------------------------------

function addExpr(ctx: Ctx, el: B0Element, attrName: string, src: string, path: string, allowX = false): void {
  const ref: ExprRef = { el, attr: attrName, path, src, allowX };
  if (el.name === 'b0-calc' && attrName === 'expr') ref.calc = attr(el, 'name') ?? undefined;
  try {
    ref.parsed = parseExpr(src);
  } catch (e) {
    ctx.error('B0_EXPR_SYNTAX', `${attrName}="${src.length > 60 ? src.slice(0, 57) + '…' : src}": ${(e as Error).message}`, el, path);
  }
  ctx.exprs.push(ref);
}

function buildModel(ctx: Ctx): B0Model {
  const values = ctx.values;
  const used = new Set<string>();
  const calcDeps = new Map<string, Set<string>>();

  for (const ref of ctx.exprs) {
    if (!ref.parsed) continue;
    const names = exprNames(ref.parsed);
    for (const n of names) used.add(n);
    const types = (n: string): ValueType | undefined => (n === 'x' && ref.allowX ? 'number' : values.get(n)?.type);
    try {
      const unknown = new Set<string>();
      typeOf(ref.parsed, types, (n) => unknown.add(n));
      for (const n of unknown) {
        ctx.error(
          'B0_NAME_UNKNOWN',
          n === 'x' ? `"x" exists only inside a <b0-series> expr` : `${ref.attr} reads "${n}", but no element defines name="${n}"`,
          ref.el,
          ref.path,
        );
      }
    } catch (e) {
      if (e instanceof ExprError) ctx.error('B0_EXPR_TYPE', `${ref.attr}="${ref.src.slice(0, 60)}": ${e.message}`, ref.el, ref.path);
      else throw e;
    }
    if (ref.calc && values.get(ref.calc)?.kind === 'calc') {
      values.get(ref.calc)!.expr = ref.parsed;
      calcDeps.set(ref.calc, new Set([...names].filter((n) => values.get(n)?.kind === 'calc')));
    }
  }

  for (const v of values.values()) {
    if (!used.has(v.name)) {
      ctx.issue('warning', 'B0_UNUSED_VALUE', `The value "${v.name}" is defined but nothing reads it`, v.el, v.el.name);
    }
  }

  // Dependency order of calcs; cycles are errors.
  const order: string[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const reported = new Set<string>();
  const dfs = (name: string, trail: string[]): void => {
    const s = state.get(name);
    if (s === 'done') return;
    if (s === 'visiting') {
      const cycle = [...trail.slice(trail.indexOf(name)), name];
      const key = [...cycle].sort().join(',');
      if (!reported.has(key)) {
        reported.add(key);
        const el = values.get(name)!.el;
        ctx.error('B0_CYCLE', `These values depend on each other in a loop: ${cycle.join(' → ')}`, el, 'b0-calc');
      }
      return;
    }
    state.set(name, 'visiting');
    for (const d of calcDeps.get(name) ?? []) dfs(d, [...trail, name]);
    state.set(name, 'done');
    order.push(name);
  };
  for (const v of values.values()) if (v.kind === 'calc') dfs(v.name, []);

  const model: B0Model = { values, calcOrder: order };
  // Initial calc values (best effort: a cycle leaves NaN).
  const initial = initialValues(model);
  for (const name of order) values.get(name)!.initial = initial.get(name) ?? NaN;

  checkSeriesPoints(ctx, model, initial);
  return model;
}

/** Initial value of every name: controls from their attributes, calcs evaluated in order. */
export function initialValues(model: B0Model): Map<string, Value> {
  const env = new Map<string, Value>();
  for (const v of model.values.values()) if (v.kind !== 'calc') env.set(v.name, v.initial);
  return computeCalcs(model, env);
}

/** Recomputes every b0-calc from the control values in `env` (mutates and returns it). */
export function computeCalcs(model: B0Model, env: Map<string, Value>): Map<string, Value> {
  for (const name of model.calcOrder) {
    const def = model.values.get(name)!;
    env.set(name, def.expr ? evaluate(def.expr, (n) => env.get(n)) : NaN);
  }
  return env;
}

function checkSeriesPoints(ctx: Ctx, model: B0Model, env: Map<string, Value>): void {
  for (const ref of ctx.exprs) {
    if (ref.el.name !== 'b0-series' || ref.attr !== 'expr') continue;
    const get = (a: string, fallback: number | null): number | null => {
      const src = attr(ref.el, a);
      if (src === null) return fallback;
      try {
        const v = evaluate(parseExpr(src), (n) => env.get(n));
        return typeof v === 'number' ? v : NaN;
      } catch {
        return NaN;
      }
    };
    const from = get('from', NaN)!;
    const to = get('to', NaN)!;
    const step = get('step', null) ?? (to - from) / 100;
    if (![from, to, step].every(Number.isFinite)) continue;
    if (step <= 0 && to !== from) {
      ctx.error('B0_ATTRIBUTE_INVALID', 'step must be greater than 0 (at the initial values)', ref.el, ref.path);
      continue;
    }
    const points = step > 0 ? Math.floor(Math.abs(to - from) / step) + 1 : 1;
    if (points > LIMITS.points) ctx.error('B0_LIMIT', `This series has ${points} points at the initial values; the limit is ${LIMITS.points}`, ref.el, ref.path);
  }
  void model;
}
