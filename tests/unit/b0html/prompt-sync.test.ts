// The author prompt (spec/b0html/author-prompt.md) is what writers' AIs follow. Anything the
// validator accepts but the prompt never mentions is a feature no AI will use — so adding to the
// allow-list without updating the prompt fails here (spec/b0html/author-prompt.md "Keeping it in sync").
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { FUNCTION_NAMES } from '@/lib/b0html/expr';
import { BINDABLE_SVG_ATTRS, COLOR_TOKENS, COMPONENTS, HTML_ELEMENTS, SVG_ATTRS, SVG_ELEMENTS, CLASSES } from '@/lib/b0html/spec';

const md = readFileSync(path.join(import.meta.dirname, '..', '..', '..', 'spec', 'b0html', 'author-prompt.md'), 'utf8');
const prompt = /````text\n([\s\S]*?)\n````/.exec(md)![1];
const words = new Set(prompt.split(/[^A-Za-z0-9_:-]+/).filter(Boolean));
const has = (w: string) => words.has(w) || prompt.includes(w);

describe('author prompt ↔ allow-list', () => {
  it('names every component and its attributes', () => {
    for (const [name, def] of Object.entries(COMPONENTS)) {
      expect(has(name), name).toBe(true);
      for (const a of Object.keys(def.attrs)) expect(has(a), `${name} ${a}`).toBe(true);
    }
  });
  it('names every HTML element and SVG element', () => {
    for (const el of [...Object.keys(HTML_ELEMENTS), ...SVG_ELEMENTS]) expect(words.has(el), el).toBe(true);
  });
  it('names every SVG attribute and every bindable attribute', () => {
    for (const a of [...Object.keys(SVG_ATTRS), ...BINDABLE_SVG_ATTRS]) expect(has(a), a).toBe(true);
  });
  it('names every class (colour classes via their tokens)', () => {
    for (const c of COLOR_TOKENS) expect(words.has(c), c).toBe(true);
    for (const c of Object.keys(CLASSES).filter((c) => !/^b0-(fill|stroke|ink)-/.test(c))) expect(words.has(c), c).toBe(true);
  });
  it('names every function', () => {
    for (const f of FUNCTION_NAMES) expect(has(f), f).toBe(true);
  });
  it('carries the exact runtime line', () => {
    expect(prompt).toContain('<script src="https://blog0.smalltech.in/b0/v1/runtime.js" defer></script>');
  });
});
