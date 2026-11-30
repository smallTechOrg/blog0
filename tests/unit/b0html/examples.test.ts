// The spec examples (spec/b0html/examples/) are the format's golden files: they must validate with
// no errors and no warnings, and rebuild to content that validates again.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { serializeChildren, standaloneFile } from '@/lib/b0html/serialize';
import { snapshot } from '@/lib/b0html/snapshot';
import { validateDocument } from '@/lib/b0html/validate';
import { parseB0Html } from '@/server/b0html/parse';

const DIR = path.join(import.meta.dirname, '..', '..', '..', 'spec', 'b0html', 'examples');
const EXAMPLES = ['compound-interest.html', 'binary-search.html', 'starter.html'];

describe.each(EXAMPLES)('%s', (file) => {
  const source = readFileSync(path.join(DIR, file), 'utf8');

  it('validates with no issues', () => {
    const result = validateDocument(parseB0Html(source));
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.title.length).toBeGreaterThan(0);
  });

  it('rebuilds to a file that validates again with the same content', () => {
    const first = validateDocument(parseB0Html(source));
    const content = serializeChildren(first.doc!);
    const rebuilt = standaloneFile({ title: first.title, description: first.description, content, runtimeUrl: 'https://blog0.smalltech.in/b0/v1/runtime.js' });
    const second = validateDocument(parseB0Html(rebuilt));
    expect(second.issues).toEqual([]);
    expect(serializeChildren(second.doc!)).toBe(content);
  });

  it('snapshots without leaving any b0-value empty', () => {
    const result = validateDocument(parseB0Html(source));
    const html = serializeChildren(snapshot(result.doc!, result.model!));
    expect(html).not.toMatch(/<b0-value[^>]*><\/b0-value>/);
  });
});
