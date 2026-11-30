// The server snapshot (spec/b0html/format-v1.md §13): every binding evaluated at the initial
// values and written into the tree, so readers without JavaScript (and search engines) see a
// correct static page, and the runtime starts from exactly what is already on screen.

import { bindingEffects, valueText, type Env } from './bindings';
import { formatValue, parseFormat } from './format';
import { attr, cloneTree, removeAttr, setAttr, type B0Element } from './tree';
import { initialValues, type B0Model } from './validate';

function apply(el: B0Element, env: Env): void {
  const fx = bindingEffects(
    el.attrs.map((a) => a.name),
    (n) => attr(el, n),
    env,
  );
  if (fx.shown === false) setAttr(el, 'hidden', '');
  if (fx.text !== undefined) el.children = [{ type: 'text', value: fx.text }];
  if (fx.className !== undefined) {
    setAttr(el, 'data-b0-base-class', attr(el, 'class') ?? '');
    if (fx.className) setAttr(el, 'class', fx.className);
    else removeAttr(el, 'class');
  }
  for (const [name, value] of fx.attrs ?? []) setAttr(el, name, value);
  if (fx.transform) setAttr(el, 'transform', fx.transform);

  switch (el.name) {
    case 'b0-value':
      el.children = [{ type: 'text', value: valueText(attr(el, 'expr'), attr(el, 'format'), env) }];
      break;
    case 'b0-slider': {
      const name = attr(el, 'name') ?? '';
      el.children = [{ type: 'text', value: `${attr(el, 'label') ?? ''}: ${formatValue(env(name) ?? NaN, parseFormat(attr(el, 'format')))}` }];
      break;
    }
    case 'b0-toggle': {
      const on = env(attr(el, 'name') ?? '') === 1;
      el.children = [{ type: 'text', value: `${attr(el, 'label') ?? ''}: ${on ? 'on' : 'off'}` }];
      break;
    }
    case 'b0-play':
      el.children = [{ type: 'text', value: attr(el, 'label') ?? '' }];
      break;
  }
  for (const c of el.children) if (c.type === 'element') apply(c, env);
}

/** A copy of the b0-doc with every binding applied at the initial values. */
export function snapshot(doc: B0Element, model: B0Model): B0Element {
  const copy = cloneTree(doc);
  const values = initialValues(model);
  const env: Env = (n) => values.get(n);
  for (const c of copy.children) if (c.type === 'element') apply(c, env);
  return copy;
}
