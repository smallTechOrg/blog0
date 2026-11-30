// The text version of an HTML explainer (src/lib/b0html/text.ts): what search, RSS and newsletters
// get for an HTML article — deterministic, at the initial values, never shown as a Read mode.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { snapshot } from '@/lib/b0html/snapshot';
import { extractText, leadParagraph } from '@/lib/b0html/text';
import { validateDocument } from '@/lib/b0html/validate';
import { parseB0Html } from '@/server/b0html/parse';

const RUNTIME = '<script src="https://blog0.smalltech.in/b0/v1/runtime.js" defer></script>';
const file = (content: string) => `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>T</title>\n${RUNTIME}\n</head>\n<body>\n<b0-doc version="1">\n${content}\n</b0-doc>\n</body>\n</html>\n`;

function textOf(source: string) {
  const r = validateDocument(parseB0Html(source));
  expect(r.issues.filter((i) => i.severity === 'error')).toEqual([]);
  return extractText(snapshot(r.doc!, r.model!));
}

describe('extractText', () => {
  it('keeps headings, paragraphs, lists and table rows; values read as they open; controls are left out', () => {
    const t = textOf(
      file(`<h2>Pairs</h2>
<b0-slider name="n" label="Items" min="1" max="20" value="5" format="int"></b0-slider>
<b0-calc name="pairs" expr="n * (n - 1) / 2"></b0-calc>
<p>With <b0-value expr="n" format="int"></b0-value> items there are <strong><b0-value expr="pairs" format="int"></b0-value></strong> pairs.</p>
<ul><li>One</li><li>Two<ul><li>Two point one</li></ul></li></ul>
<table><caption>Facts</caption><tbody><tr><th scope="row">A</th><td>1</td></tr></tbody></table>`),
    );
    expect(t.markdown).toBe('## Pairs\n\nWith 5 items there are 10 pairs.\n\n- One\n- Two\n- Two point one\n\nFacts\n\n- A · 1\n');
    expect(t.markdown).not.toContain('Items'); // the slider's label is interface, not text
  });

  it('includes every tab, step, reveal and hotspot (labels in bold) but not what is hidden at the start', () => {
    const t = textOf(
      file(`<b0-toggle name="more" label="More" value="off"></b0-toggle>
<p data-b0-when="more">Only when more is on.</p>
<b0-tabs><b0-tab label="First"><p>Tab one text.</p></b0-tab><b0-tab label="Second"><p>Tab two text.</p></b0-tab></b0-tabs>
<b0-reveal label="Show the formula"><p>The formula.</p></b0-reveal>
<b0-note kind="key" label="Key idea"><p>Noted.</p></b0-note>`),
    );
    expect(t.markdown).toContain('**First**\n\nTab one text.');
    expect(t.markdown).toContain('**Second**\n\nTab two text.');
    expect(t.markdown).toContain('**Show the formula**\n\nThe formula.');
    expect(t.markdown.match(/Key idea/g)).toHaveLength(1); // the note heading once
    expect(t.markdown).not.toContain('Only when more is on.');
  });

  it('charts and pictures become one-line figure notes; no chart data or svg text leaks in', () => {
    const t = textOf(
      file(`<b0-chart type="bar" label="Sales" x="year" y="n" y-label="Units"><b0-data>
year,n
2024,10
</b0-data></b0-chart>
<svg viewBox="0 0 10 10" role="img" aria-label="A dot"><text x="1" y="1">inner</text></svg>`),
    );
    expect(t.blocks).toEqual([
      { kind: 'figure', text: 'Chart: Sales, Units' },
      { kind: 'figure', text: 'A dot' },
    ]);
  });

  it('the gallery: a readable text version with a real lead paragraph', () => {
    const t = textOf(readFileSync(path.join(import.meta.dirname, '..', '..', '..', 'spec', 'b0html', 'examples', 'gallery.html'), 'utf8'));
    expect(t.words).toBeGreaterThan(300);
    expect(leadParagraph(t.blocks)).toMatch(/^A fresh cup loses heat fast/);
    expect(t.markdown).toContain('Your coffee drops to a comfortable 60 °C after about 12.7 minutes.');
  });
});
