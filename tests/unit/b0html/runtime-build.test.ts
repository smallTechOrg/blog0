// Stale-artifact guard: public/b0/v1/* must be exactly what `pnpm b0:runtime` builds now, and the
// runtime's token copies (standalone file, desk forced-theme preview) must equal design.css.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { B0_TOKENS_DARK, B0_TOKENS_LIGHT } from '@/lib/b0html/runtime/styles';

// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore -- plain .mjs build script, no types
import { buildB0Kit, OUT_DIR } from '../../../scripts/build-b0-runtime.mjs';

const ROOT = path.join(import.meta.dirname, '..', '..', '..');

describe('public/b0/v1 author kit', () => {
  it('is up to date with src/lib/b0html and spec/b0html (run pnpm b0:runtime)', async () => {
    const kit = (await buildB0Kit()) as Record<string, string>;
    for (const [name, body] of Object.entries(kit)) {
      expect(readFileSync(path.join(OUT_DIR as string, name), 'utf8'), `public/b0/v1/${name} is stale — run pnpm b0:runtime`).toBe(body);
    }
  }, 30_000);

  it('prompt.txt is the prompt block, starting with the role line', () => {
    const prompt = readFileSync(path.join(ROOT, 'public', 'b0', 'v1', 'prompt.txt'), 'utf8');
    expect(prompt.startsWith('You are converting an existing HTML page into "blog0 HTML v1"')).toBe(true);
    expect(prompt).not.toContain('````');
  });
});

function block(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(selector + ' {');
  if (start < 0) throw new Error(`no ${selector} block in design.css`);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  const out: Record<string, string> = {};
  for (const m of body.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

describe('runtime token copies', () => {
  const css = readFileSync(path.join(ROOT, 'src', 'styles', 'design.css'), 'utf8');
  const LAYOUT = new Set(['--col', '--headh', '--booth']);

  it('light tokens equal :root in design.css', () => {
    const want = Object.fromEntries(Object.entries(block(css, ':root')).filter(([k]) => !LAYOUT.has(k)));
    expect(B0_TOKENS_LIGHT).toEqual(want);
  });

  it('dark tokens equal :root[data-theme="dark"] in design.css', () => {
    expect(B0_TOKENS_DARK).toEqual(block(css, ':root[data-theme="dark"]'));
  });
});
