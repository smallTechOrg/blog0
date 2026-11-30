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
const EXAMPLES = ['compound-interest.html', 'binary-search.html', 'starter.html', 'gallery.html'];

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

describe('the server snapshot draws every chart (readers without JavaScript see it)', () => {
  const source = readFileSync(path.join(DIR, 'gallery.html'), 'utf8');
  const result = validateDocument(parseB0Html(source));
  const html = serializeChildren(snapshot(result.doc!, result.model!));
  const charts = html.match(/<b0-chart[\s\S]*?<\/b0-chart>/g) ?? [];

  it('every chart type gets a static svg, title and screen-reader table', () => {
    expect(charts).toHaveLength(5);
    for (const c of charts) {
      expect(c).toMatch(/<p class="b0-chart__title" data-b0-ssr="">/);
      expect(c).toMatch(/<svg class="b0-chart__svg"[^>]*role="img"/);
      expect(c).toMatch(/<table class="b0-sr" data-b0-ssr=""><caption>/);
    }
    expect(charts[0]).toContain('class="b0-stroke-s1"'); // line
    expect(charts[0]).toContain('class="b0-chart__mark"'); // b0-mark at t_drink
    expect(charts[0]).toContain('class="b0-chart__legend" aria-hidden="true" hidden=""'); // second series hidden at the start
    expect(charts[1].match(/<rect class="b0-fill-s[123]"/g)).toHaveLength(12); // 4 rows × 3 columns
    expect(charts[2].match(/<circle class="b0-fill-s1"/g)).toHaveLength(9); // scatter readings
    expect(charts[3].match(/<text class="b0-chart__cat"/g)).toHaveLength(4); // bars by category: one label per row
    expect(charts[3]).toContain('>Tea in a pot</text>');
    expect(charts[4]).toContain('fill-opacity="0.18"'); // area
  });

  it('the static chart is the initial state: the drinkable mark sits where the sentence says', () => {
    // 90 °C in a 21 °C room, ceramic, no lid: ln(69 / 39) / 0.045 ≈ 12.7 minutes
    expect(html).toContain('>12.7</b0-value> minutes');
    expect(charts[0]).toContain('>Drinkable</text>');
  });

  it('the rebuilt source (what Download serves) carries no snapshot parts', () => {
    expect(serializeChildren(result.doc!)).not.toContain('data-b0-ssr');
  });
});
