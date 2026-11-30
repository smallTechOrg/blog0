// mountB0 — brings blog0 HTML v1 content to life (spec/b0html/format-v1.md §13). Used by blog0's
// reader + desk preview (root = the `.b0doc` container holding the rebuilt content) and by the
// standalone runtime (root = the author's `<b0-doc>`). It builds the value model with the shared
// validator, renders every component, and re-applies every binding after each change (batched per
// animation frame). Idempotent over the server snapshot. Touches nothing outside `root`.

import { bindingEffects, valueText, type Env } from '../bindings';
import type { Value } from '../expr';
import { BIND_PREFIX, COMPONENTS, TRANSFORM_BINDINGS } from '../spec';
import { computeCalcs, initialValues, validateContent } from '../validate';
import { renderChart } from './chart';
import { renderChoice, renderCompare, renderHotspots, renderInfo, renderNote, renderPlay, renderQuiz, renderReveal, renderSlider, renderSteps, renderTabs, renderToggle } from './components';
import { domElement } from './dom-tree';
import type { Rt } from './dom';
import { B0_COMPONENT_CSS } from './styles';

const STYLE_ID = 'b0html-css';
const MOUNTED = new WeakMap<HTMLElement, () => void>();
/** The content as it was before the first render, so a re-mount (React Strict Mode, HMR) starts clean. */
const PRISTINE = new WeakMap<HTMLElement, string>();
const SENTINEL = 'b0html-mounted';

function hasSentinel(root: HTMLElement): boolean {
  for (const n of Array.from(root.childNodes)) if (n.nodeType === 8 && n.nodeValue === SENTINEL) return true;
  return false;
}

/** Injects the component stylesheet once per document. */
export function ensureB0Styles(doc: Document = document): void {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = B0_COMPONENT_CSS;
  doc.head.append(style);
}

/** Defines every b0-* tag as a plain custom element (so `:defined` styling works). */
export function defineB0Elements(): void {
  if (typeof customElements === 'undefined') return;
  for (const tag of Object.keys(COMPONENTS)) {
    if (!customElements.get(tag)) customElements.define(tag, class extends HTMLElement {});
  }
}

const RENDERERS: Record<string, (el: HTMLElement, rt: Rt) => void> = {
  'b0-slider': renderSlider,
  'b0-toggle': renderToggle,
  'b0-choice': renderChoice,
  'b0-play': renderPlay,
  'b0-note': (el) => renderNote(el),
  'b0-reveal': renderReveal,
  'b0-compare': (el) => renderCompare(el),
  'b0-tabs': renderTabs,
  'b0-steps': renderSteps,
  'b0-quiz': renderQuiz,
  'b0-chart': renderChart,
  'b0-hotspots': renderHotspots,
  'b0-info': renderInfo,
};

/** Elements whose attributes carry bindings (re-applied on every change). */
function isBound(el: Element): boolean {
  if (el.localName === 'b0-value') return true;
  if (el.closest('b0-chart') && el.localName !== 'b0-chart') return false; // series/marks: drawn by the chart
  for (const a of Array.from(el.attributes)) {
    if (a.name === 'data-b0-when' || a.name === 'data-b0-class' || a.name === 'data-b0-text' || a.name.startsWith(BIND_PREFIX) || (TRANSFORM_BINDINGS as readonly string[]).includes(a.name)) return true;
  }
  return false;
}

function applyBinding(el: Element, env: Env): void {
  if (el.localName === 'b0-value') {
    el.textContent = valueText(el.getAttribute('expr'), el.getAttribute('format'), env);
  }
  const fx = bindingEffects(
    el.getAttributeNames(),
    (n) => el.getAttribute(n),
    env,
  );
  if (fx.shown !== undefined) el.toggleAttribute('hidden', !fx.shown);
  if (fx.text !== undefined && el.textContent !== fx.text) el.textContent = fx.text;
  if (fx.className !== undefined) {
    if (fx.className) el.setAttribute('class', fx.className);
    else el.removeAttribute('class');
  }
  for (const [name, value] of fx.attrs ?? []) el.setAttribute(name, value);
  if (fx.transform !== undefined) {
    if (fx.transform) el.setAttribute('transform', fx.transform);
    else el.removeAttribute('transform');
  }
}

/** Mounts the runtime on `root` (a `.b0doc` container or the `<b0-doc>` element). Returns cleanup. */
export function mountB0(root: HTMLElement): () => void {
  MOUNTED.get(root)?.();
  // Rendered by us before → restore the authored content; new content (e.g. React replaced it) → remember it.
  if (hasSentinel(root) && PRISTINE.has(root)) root.innerHTML = PRISTINE.get(root)!;
  else PRISTINE.set(root, root.innerHTML);
  // The snapshot's static charts are replaced by live ones (and are not part of the content model).
  for (const n of Array.from(root.querySelectorAll('[data-b0-ssr]'))) n.remove();
  ensureB0Styles(root.ownerDocument);
  defineB0Elements();

  // The value model, from the content as it is now (validated already; issues ignored here).
  const { model } = validateContent(domElement(root));
  const values = initialValues(model);
  const env: Env = (n) => values.get(n);
  const updates: Array<() => void> = [];
  const cleanups: Array<() => void> = [];
  let frame = 0;
  let uid = 0;
  let mounting = true;

  // Base classes for data-b0-class are recorded once (the snapshot may already have done it).
  const bound = Array.from(root.querySelectorAll('*')).filter(isBound);
  for (const el of bound) {
    if (el.hasAttribute('data-b0-class') && !el.hasAttribute('data-b0-base-class')) el.setAttribute('data-b0-base-class', el.getAttribute('class') ?? '');
  }

  const flush = () => {
    frame = 0;
    for (const u of updates) u();
    for (const el of bound) applyBinding(el, env);
  };
  const schedule = () => {
    if (mounting || frame) return;
    frame = requestAnimationFrame(flush);
  };

  // In-page links (#id): open whatever hides the target (reveal, tab, step, hotspot), then scroll to it.
  const revealers = new Map<Element, () => void>();
  const decode = (s: string): string => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  };
  const goTo = (id: string, smooth: boolean): boolean => {
    let target: Element | null = null;
    try {
      target = root.querySelector('#' + CSS.escape(id));
    } catch {
      return false;
    }
    if (!target) return false;
    const chain: Array<() => void> = [];
    for (let n: Element | null = target; n && n !== root; n = n.parentElement) {
      const show = revealers.get(n);
      if (show) chain.unshift(show); // outermost first
    }
    for (const show of chain) show();
    if (chain.length) {
      if (frame) cancelAnimationFrame(frame);
      flush(); // apply now so the target is laid out before scrolling
    }
    const el = target as HTMLElement;
    el.scrollIntoView({ behavior: smooth && !reducedMotion ? 'smooth' : 'auto', block: 'start' });
    if (!el.matches('a[href], button, input, [tabindex]')) el.setAttribute('tabindex', '-1');
    el.focus({ preventScroll: true });
    return true;
  };
  const onClick = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.('a[href^="#"]');
    if (!a || !root.contains(a)) return;
    const id = decode((a.getAttribute('href') ?? '').slice(1));
    if (id && goTo(id, true)) {
      e.preventDefault();
      try {
        history.replaceState(history.state, '', '#' + id);
      } catch {
        /* sandboxed: the scroll already happened */
      }
    }
  };

  const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rt: Rt = {
    get: (n) => values.get(n),
    set: (n: string, v: Value) => {
      if (values.get(n) === v) return;
      values.set(n, v);
      computeCalcs(model, values);
      schedule();
    },
    env,
    onUpdate: (fn) => updates.push(fn),
    cleanup: (fn) => cleanups.push(fn),
    uid: (prefix) => `${prefix}-${++uid}-${Math.random().toString(36).slice(2, 7)}`,
    reducedMotion,
    revealer: (el, show) => revealers.set(el, show),
  };

  // Render outermost-first so containers wrap their authored children before inner controls render.
  for (const el of Array.from(root.querySelectorAll<HTMLElement>(Object.keys(RENDERERS).join(',')))) {
    try {
      RENDERERS[el.localName](el, rt);
    } catch (e) {
      // eslint-disable-next-line no-console -- an author-visible diagnostic; the page keeps working
      console.error(`[blog0 HTML] could not render <${el.localName}>`, e);
    }
  }
  mounting = false;
  flush();
  root.append(document.createComment(SENTINEL));
  root.addEventListener('click', onClick);
  const onHash = () => {
    if (location.hash.length > 1) goTo(decode(location.hash.slice(1)), true);
  };
  window.addEventListener('hashchange', onHash);
  cleanups.push(() => {
    root.removeEventListener('click', onClick);
    window.removeEventListener('hashchange', onHash);
  });
  // opened at …#id: show that part
  if (location.hash.length > 1) goTo(decode(location.hash.slice(1)), false);

  const cleanup = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    for (const c of cleanups.splice(0)) c();
    updates.length = 0;
    MOUNTED.delete(root);
  };
  MOUNTED.set(root, cleanup);
  return cleanup;
}
