// The standalone runtime (public/b0/v1/runtime.js) — what an author's file loads with its one
// runtime line. It validates the file as written (from a clone taken before anything renders),
// shows the result in a dev bar with theme + width switches, and brings the content to life with
// the same mountB0 blog0 uses. The desk's upload check (parse5, with line numbers) is authoritative.
/* eslint-disable no-console -- the console listing is part of the author's check */

import { VALIDATOR_VERSION } from '../spec';
import { validateDocument, type B0Issue } from '../validate';
import { domDocument } from './dom-tree';
import { h } from './dom';
import { mountB0 } from './mount';
import { B0_STANDALONE_CSS } from './styles';

declare global {
  interface Window {
    b0html?: { version: string; issues: B0Issue[] };
  }
}

const script = document.currentScript as HTMLScriptElement | null;
const scriptOrigin = (() => {
  try {
    return script?.src ? new URL(script.src).origin : location.origin;
  } catch {
    return location.origin;
  }
})();

function devBar(issues: B0Issue[]): HTMLElement {
  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  const ok = errors.length === 0;
  const statusText = ok
    ? `✓ Follows the format${warnings.length ? ` · ${warnings.length} warning${warnings.length === 1 ? '' : 's'}` : ''}`
    : `✗ ${errors.length} problem${errors.length === 1 ? '' : 's'}${warnings.length ? ` · ${warnings.length} warning${warnings.length === 1 ? '' : 's'}` : ''}`;
  const list = h('ol', { class: 'b0dev__list', hidden: ok });
  for (const i of [...errors, ...warnings]) {
    list.append(
      h('li', { 'data-code': i.code }, h('span', { class: 'b0dev__code', text: `${i.severity === 'warning' ? '⚠ ' : ''}${i.code}` }), ` ${i.message} `, h('span', { class: 'b0dev__path', text: `(${i.path})` })),
    );
  }
  const status = h('button', { type: 'button', class: 'b0dev__status', 'data-ok': String(ok), 'aria-expanded': String(!ok), text: statusText });
  status.addEventListener('click', () => {
    list.hidden = !list.hidden;
    status.setAttribute('aria-expanded', String(!list.hidden));
  });
  if (!issues.length) status.disabled = true;

  const group = (label: string, options: Array<[string, string]>, current: string, pick: (v: string) => void) => {
    const g = h('div', { class: 'b0dev__group', role: 'group', 'aria-label': label });
    const buttons = options.map(([v, text]) => {
      const b = h('button', { type: 'button', 'data-value': v, 'aria-pressed': String(v === current), text });
      b.addEventListener('click', () => {
        for (const o of buttons) o.setAttribute('aria-pressed', String(o === b));
        pick(v);
      });
      return b;
    });
    g.append(...buttons);
    return g;
  };
  const theme = group('Theme', [['os', 'OS'], ['light', 'Light'], ['dark', 'Dark']], 'os', (v) => {
    if (v === 'os') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', v);
  });
  theme.classList.add('b0dev__theme');
  const width = group('Width', [['desktop', 'Desktop'], ['phone', 'Phone']], 'desktop', (v) => document.body.classList.toggle('b0dev-phone', v === 'phone'));

  return h(
    'header',
    { class: 'b0dev', role: 'region', 'aria-label': 'blog0 HTML check' },
    h('div', { class: 'b0dev__bar' }, h('span', { class: 'b0dev__brand', title: 'If this differs from the checker version on the desk, reload with Cmd/Ctrl+Shift+R', text: `blog0 HTML v1 · checker ${VALIDATOR_VERSION}` }), status, theme, width, h('span', { class: 'b0dev__note', text: 'Line numbers appear when you upload to blog0.' })),
    list,
  );
}

function start(): void {
  // 1. Validate the file exactly as the browser parsed it, before anything renders.
  const clone = document.documentElement.cloneNode(true) as Element;
  const result = validateDocument(domDocument(clone, document.doctype !== null), { runtimeOrigins: [scriptOrigin], mediaOrigins: [scriptOrigin] });
  window.b0html = { version: VALIDATOR_VERSION, issues: result.issues };
  if (result.issues.length) {
    console.groupCollapsed(`[blog0 HTML] ${result.ok ? 'follows the format' : 'does not follow the format'} — ${result.issues.length} issue(s)`);
    for (const i of result.issues) (i.severity === 'error' ? console.error : console.warn)(`${i.code}: ${i.message} (${i.path})`);
    console.groupEnd();
  }

  // 2. Page styles + the dev bar.
  const style = document.createElement('style');
  style.id = 'b0html-standalone-css';
  style.textContent = B0_STANDALONE_CSS;
  document.head.append(style);
  document.body.prepend(devBar(result.issues));

  // 3. Bring the content to life.
  const doc = document.querySelector<HTMLElement>('body > b0-doc');
  if (doc) {
    // What blog0 puts above the content: the article's own head (title, byline, date), not the file's.
    const desc = document.querySelector('meta[name="description"]')?.getAttribute('content');
    doc.before(
      h(
        'div',
        { class: 'b0dev__head', 'aria-label': 'Preview of the article head blog0 adds' },
        h('p', { class: 'b0dev__meta', text: 'Topic · Author · Date — added by blog0' }),
        h('h1', { class: 'b0dev__title', text: document.title || 'Article title' }),
        desc ? h('p', { class: 'b0dev__dek', text: desc }) : null,
      ),
    );
    mountB0(doc);
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
else start();
