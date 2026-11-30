// blog0 HTML v1 validator (spec/b0html/format-v1.md §12): one rejected file per error code, the
// XSS corpus (spec/capabilities/html-mode.md → Success Criteria), and the rebuild guarantee.
import { describe, expect, it } from 'vitest';

import { serializeChildren } from '@/lib/b0html/serialize';
import { snapshot } from '@/lib/b0html/snapshot';
import { validateDocument, type B0IssueCode } from '@/lib/b0html/validate';
import { parseB0Html } from '@/server/b0html/parse';

const RUNTIME = '<script src="https://blog0.smalltech.in/b0/v1/runtime.js" defer></script>';

function file(content: string, head = ''): string {
  return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>T</title>\n${RUNTIME}\n${head}</head>\n<body>\n<b0-doc version="1">\n${content}\n</b0-doc>\n</body>\n</html>\n`;
}

function check(source: string) {
  return validateDocument(parseB0Html(source), { mediaOrigins: ['https://blog0.smalltech.in'] });
}

function codes(source: string): B0IssueCode[] {
  return check(source).issues.filter((i) => i.severity === 'error').map((i) => i.code);
}

const SVG = (inner: string, attrs = '') => `<svg viewBox="0 0 10 10" role="img" aria-label="d"${attrs}>${inner}</svg>`;

describe('valid documents', () => {
  it('a minimal document passes', () => {
    expect(check(file('<p>Hello</p>')).issues).toEqual([]);
  });

  it('accepts the conversion report comment (author-prompt.md rule 0) and never stores it', () => {
    const report = '<!-- blog0-conversion v1\nsource: Old page\nconverted: rate slider -> b0-slider rate\nnot converted: canvas game -> still SVG of the start\n-->';
    const r = check(file(`${report}\n<p>Hello</p>`));
    expect(r.issues).toEqual([]);
    expect(serializeChildren(r.doc!)).not.toContain('blog0-conversion');
  });

  it('reports line numbers from the source', () => {
    const r = check(file('<p>ok</p>\n<p onclick="x()">bad</p>'));
    const issue = r.issues.find((i) => i.code === 'B0_ATTRIBUTE_NOT_ALLOWED')!;
    expect(issue.line).toBe(11);
    expect(issue.path).toBe('b0-doc > p[2]');
  });
});

describe('bars by category (text labels in a bar chart x column)', () => {
  const data = (type: string, rows: string, extra = '') => file(`<b0-chart type="${type}" label="By sector" x="sector" y="n"${extra}><b0-data>\nsector,n\n${rows}\n</b0-data></b0-chart>`);

  it('a bar chart accepts text labels in its x column', () => {
    expect(check(data('bar', 'Technology,10\nRetail and consumer goods,5')).issues).toEqual([]);
  });

  it('a line chart does not, and says where text is allowed', () => {
    const r = check(data('line', 'Technology,10\nRetail,5'));
    expect(r.issues.map((i) => i.code)).toEqual(['B0_ATTRIBUTE_INVALID']);
    expect(r.issues[0].message).toContain('only in the x column of a bar chart');
  });

  it('text in a value column, an empty label, a long label and a b0-mark are rejected', () => {
    expect(codes(data('bar', 'Technology,ten'))).toEqual(['B0_ATTRIBUTE_INVALID']);
    expect(codes(data('bar', 'Technology,10\n,5'))).toEqual(['B0_ATTRIBUTE_INVALID']);
    expect(codes(data('bar', `${'x'.repeat(61)},10`))).toEqual(['B0_ATTRIBUTE_INVALID']);
    expect(codes(file('<b0-chart type="bar" label="L" x="sector" y="n"><b0-data>\nsector,n\nTech,1\n</b0-data><b0-mark x="1" label="m"></b0-mark></b0-chart>'))).toEqual(['B0_PLACEMENT']);
  });

  it('the snapshot draws one horizontal row per label, in the order written', () => {
    const r = check(data('bar', 'Technology,10\nRetail,5\nHealthcare,7'));
    const html = serializeChildren(snapshot(r.doc!, r.model!));
    expect([...html.matchAll(/<text class="b0-chart__cat"[^>]*>([^<]*)<\/text>/g)].map((m) => m[1])).toEqual(['Technology', 'Retail', 'Healthcare']);
    expect(html.match(/<rect class="b0-fill-s1"/g)).toHaveLength(3);
  });
});

describe('y-labels (legend names for b0-data columns)', () => {
  const chart = (extra: string) => file(`<b0-chart type="bar" label="L" x="m" y="a,b"${extra}><b0-data>\nm,a,b\n1,2,3\n</b0-data></b0-chart>`);
  it('one name per y column is accepted and used in the legend', () => {
    const r = check(chart(' y-labels="January–September, October–November"'));
    expect(r.issues).toEqual([]);
    const html = serializeChildren(snapshot(r.doc!, r.model!));
    expect(html).toContain('January–September</span>');
  });
  it('the wrong count, an empty name, or y-labels without b0-data is rejected', () => {
    expect(codes(chart(' y-labels="Only one"'))).toEqual(['B0_ATTRIBUTE_INVALID']);
    expect(codes(chart(' y-labels="A, "'))).toEqual(['B0_ATTRIBUTE_INVALID']);
    expect(codes(file('<b0-chart type="line" label="L" y-labels="A"><b0-series label="s" expr="x" from="0" to="1"></b0-series></b0-chart>'))).toEqual(['B0_ATTRIBUTE_NOT_ALLOWED']);
  });
});

describe('one rejected file per error code', () => {
  const cases: Array<[B0IssueCode, string]> = [
    ['B0_PARSE', file('<p>unclosed <b0-calc name="a" expr="1"/> text</p>')],
    ['B0_NOT_B0HTML', `<!doctype html><html><head><meta charset="utf-8">${RUNTIME}</head><body><p>no doc</p></body></html>`],
    ['B0_VERSION_UNSUPPORTED', file('').replace('version="1"', 'version="2"')],
    ['B0_HEAD_INVALID', file('<p>x</p>', '<link rel="stylesheet" href="https://example.com/a.css">\n')],
    ['B0_BODY_INVALID', file('<p>x</p>').replace('</b0-doc>', '</b0-doc>\n<p>outside</p>')],
    ['B0_ELEMENT_NOT_ALLOWED', file('<div>x</div>')],
    ['B0_ATTRIBUTE_NOT_ALLOWED', file('<p style="color:red">x</p>')],
    ['B0_ATTRIBUTE_MISSING', file('<b0-slider name="a" min="0" max="1"></b0-slider><p><b0-value expr="a"></b0-value></p>')],
    ['B0_ATTRIBUTE_INVALID', file('<p class="big">x</p>')],
    ['B0_PLACEMENT', file('<b0-tab label="x"><p>orphan</p></b0-tab>')],
    ['B0_URL_NOT_ALLOWED', file('<p><a href="ftp://example.com">x</a></p>')],
    ['B0_IMAGE_INVALID', file('<img src="data:image/png;base64,AAAA" alt="x">')],
    ['B0_DUPLICATE_ID', file('<p id="a">x</p><p id="a">y</p>')],
    ['B0_NAME_DUPLICATE', file('<b0-toggle name="a" label="A"></b0-toggle><b0-toggle name="a" label="B"></b0-toggle><p data-b0-when="a">x</p>')],
    ['B0_NAME_RESERVED', file('<b0-calc name="max" expr="1"></b0-calc>')],
    ['B0_NAME_UNKNOWN', file('<p><b0-value expr="nothing + 1"></b0-value></p>')],
    ['B0_EXPR_SYNTAX', file('<p><b0-value expr="1 +"></b0-value></p>')],
    ['B0_EXPR_TYPE', file('<b0-choice name="m" label="M"><b0-option value="a">A</b0-option><b0-option value="b">B</b0-option></b0-choice><p><b0-value expr="m + 1"></b0-value></p>')],
    ['B0_CYCLE', file('<b0-calc name="a" expr="b + 1"></b0-calc><b0-calc name="b" expr="a + 1"></b0-calc><p><b0-value expr="a"></b0-value></p>')],
    ['B0_LIMIT', file(`<b0-reveal label="${'x'.repeat(121)}"><p>y</p></b0-reveal>`)],
  ];
  it.each(cases)('%s', (code, source) => {
    expect(codes(source)).toContain(code);
  });

  it('warns about an unused value and a decorative image, without rejecting', () => {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const r = check(file(`<b0-toggle name="a" label="A"></b0-toggle><img src="data:image/png;base64,${png}" alt="">`));
    expect(r.ok).toBe(true);
    expect(r.issues.map((i) => i.code).sort()).toEqual(['B0_DECORATIVE_IMAGE', 'B0_UNUSED_VALUE']);
    expect(r.images).toHaveLength(1);
    expect(r.images[0].mime).toBe('image/png');
  });
});

describe('component rules', () => {
  it('quiz: one correct answer unless multiple', () => {
    const q = (attrs: string, answers: string) => file(`<b0-quiz${attrs}><b0-prompt><p>Q?</p></b0-prompt>${answers}</b0-quiz>`);
    expect(codes(q('', '<b0-answer correct>a</b0-answer><b0-answer correct>b</b0-answer>'))).toContain('B0_PLACEMENT');
    expect(codes(q(' multiple', '<b0-answer correct>a</b0-answer><b0-answer correct>b</b0-answer>'))).toEqual([]);
    expect(codes(q('', '<b0-answer>a</b0-answer><b0-answer>b</b0-answer>'))).toContain('B0_PLACEMENT');
  });

  it('steps: 2–30 steps, stage first', () => {
    expect(codes(file('<b0-steps><b0-step label="a"><p>1</p></b0-step></b0-steps>'))).toContain('B0_PLACEMENT');
    expect(codes(file('<b0-steps><b0-step label="a"><p>1</p></b0-step><b0-stage><p>s</p></b0-stage><b0-step label="b"><p>2</p></b0-step></b0-steps>'))).toContain('B0_PLACEMENT');
  });

  it('no nesting of the same component', () => {
    expect(codes(file('<b0-reveal label="a"><b0-reveal label="b"><p>x</p></b0-reveal></b0-reveal>'))).toContain('B0_PLACEMENT');
  });

  it('slider: min < max and value within range', () => {
    expect(codes(file('<b0-slider name="a" label="A" min="5" max="1"></b0-slider><p data-b0-when="a">x</p>'))).toContain('B0_ATTRIBUTE_INVALID');
    expect(codes(file('<b0-slider name="a" label="A" min="0" max="1" value="3"></b0-slider><p data-b0-when="a">x</p>'))).toContain('B0_ATTRIBUTE_INVALID');
  });

  it('chart with CSV data: columns must exist', () => {
    const chart = (attrs: string) => file(`<b0-chart type="bar" label="L"${attrs}><b0-data>\nyear,sales\n2023,1\n2024,2\n</b0-data></b0-chart>`);
    expect(codes(chart(' x="year" y="sales"'))).toEqual([]);
    expect(codes(chart(' x="year" y="costs"'))).toContain('B0_ATTRIBUTE_INVALID');
  });

  it('series may read x; nothing else may', () => {
    expect(codes(file('<b0-chart type="line" label="L"><b0-series label="s" expr="x * 2" from="0" to="5"></b0-series></b0-chart>'))).toEqual([]);
    expect(codes(file('<p><b0-value expr="x"></b0-value></p>'))).toContain('B0_NAME_UNKNOWN');
  });

  it('series point limit at the initial values', () => {
    expect(codes(file('<b0-chart type="line" label="L"><b0-series label="s" expr="x" from="0" to="10000" step="1"></b0-series></b0-chart>'))).toContain('B0_LIMIT');
  });

  it('components inside SVG are explained', () => {
    const r = check(file(SVG('<text><b0-value expr="1"></b0-value></text>')));
    expect(r.issues.some((i) => i.code === 'B0_ELEMENT_NOT_ALLOWED' && /tspan/.test(i.message))).toBe(true);
  });

  it('SVG: viewBox and an accessible label are required', () => {
    expect(codes(file('<svg role="img" aria-label="x"><rect x="1" y="1" width="2" height="2"/></svg>'))).toContain('B0_ATTRIBUTE_MISSING');
    expect(codes(file('<svg viewBox="0 0 1 1"><rect x="1" y="1" width="2" height="2"/></svg>'))).toContain('B0_ATTRIBUTE_MISSING');
    expect(codes(file('<svg viewBox="0 0 1 1" aria-hidden="true"><rect x="1" y="1" width="2" height="2"/></svg>'))).toEqual([]);
  });

  it('SVG colours come from classes, never literals', () => {
    expect(codes(file(SVG('<rect x="0" y="0" width="1" height="1" fill="#ff0000"/>')))).toContain('B0_ATTRIBUTE_INVALID');
    expect(codes(file(SVG('<rect x="0" y="0" width="1" height="1" class="b0-fill-accent"/>')))).toEqual([]);
    expect(codes(file('<p class="b0-fill-accent">x</p>'))).toContain('B0_ATTRIBUTE_INVALID');
  });

  it('transform bindings cannot be combined with a static transform', () => {
    expect(codes(file(SVG('<g transform="translate(1 1)" data-b0-translate="1, 2"></g>')))).toContain('B0_ATTRIBUTE_INVALID');
  });

  it('id references must resolve', () => {
    expect(codes(file('<p><a href="#nowhere">x</a></p>'))).toContain('B0_ATTRIBUTE_INVALID');
    expect(codes(file('<p id="here">x</p><p><a href="#here">y</a></p>'))).toEqual([]);
  });
});

describe('XSS corpus — every file is rejected', () => {
  const corpus: Array<[string, string]> = [
    ['script', file('<script>alert(1)</script>')],
    ['SCRIPT upper case', file('<SCRIPT>alert(1)</SCRIPT>')],
    ['script in head', file('<p>x</p>', '<script>alert(1)</script>\n')],
    ['second runtime-looking script', file('<p>x</p>', '<script src="https://evil.example/b0/v1/runtime.js" defer></script>\n')],
    ['event handler', file('<p onmouseover="alert(1)">x</p>')],
    ['event handler on a component', file('<b0-reveal label="a" onclick="alert(1)"><p>x</p></b0-reveal>')],
    ['javascript: link', file('<p><a href="javascript:alert(1)">x</a></p>')],
    ['JaVaScRiPt: link', file('<p><a href="JaVaScRiPt:alert(1)">x</a></p>')],
    ['entity-encoded javascript:', file('<p><a href="&#106;avascript:alert(1)">x</a></p>')],
    ['tab-split javascript:', file('<p><a href="java\tscript:alert(1)">x</a></p>')],
    ['leading-space javascript:', file('<p><a href=" javascript:alert(1)">x</a></p>')],
    ['data:text/html link', file('<p><a href="data:text/html,<script>alert(1)</script>">x</a></p>')],
    ['data:text/html image', file('<img src="data:text/html;base64,PHNjcmlwdD4=" alt="x">')],
    ['svg image with svg+xml', file('<img src="data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" alt="x">')],
    ['remote image', file('<img src="https://evil.example/pixel.png" alt="x">')],
    ['svg onload', file('<svg viewBox="0 0 1 1" role="img" aria-label="x" onload="alert(1)"></svg>')],
    ['svg script', file(SVG('<script>alert(1)</script>'))],
    ['foreignObject', file(SVG('<foreignObject><p>x</p></foreignObject>'))],
    ['svg style', file(SVG('<style>*{}</style>'))],
    ['animate href', file(SVG('<a><animate attributeName="href" values="javascript:alert(1)"/><text>x</text></a>'))],
    ['set', file(SVG('<set attributeName="onmouseover" to="alert(1)"/>'))],
    ['use external', file(SVG('<use href="https://evil.example/x.svg#a"/>'))],
    ['xlink:href', file(SVG('<use xlink:href="#a"/>'))],
    ['noscript mutation', file('<noscript><p title="</noscript><img src=x onerror=alert(1)>"></p></noscript>')],
    ['template', file('<template><script>alert(1)</script></template>')],
    ['base', file('<p>x</p>', '<base href="https://evil.example/">\n')],
    ['meta refresh', file('<p>x</p>', '<meta http-equiv="refresh" content="0;url=https://evil.example">\n')],
    ['iframe srcdoc', file('<iframe srcdoc="<script>alert(1)</script>"></iframe>')],
    ['form action', file('<form action="https://evil.example"><input name="q"></form>')],
    ['object', file('<object data="https://evil.example/x.swf"></object>')],
    ['math', file('<math><mtext><img src=x onerror=alert(1)></mtext></math>')],
    ['style attribute url', file('<p style="background:url(javascript:alert(1))">x</p>')],
    ['unknown data attribute', file('<p data-src="x">y</p>')],
    ['srcset', file('<img src="/media/x" srcset="https://evil.example/a.png 1x" alt="x">')],
  ];
  it.each(corpus)('%s', (_label, source) => {
    expect(check(source).ok).toBe(false);
  });
});

describe('rebuild never emits markup outside the allow-list', () => {
  it('serialises only allowed elements and drops dangerous attributes even on an unvalidated tree', () => {
    const doc = parseB0Html('<!doctype html><html><body><b0-doc version="1"><p onclick="x" style="y">a</p><script>z</script><svg onload="q"><foreignObject></foreignObject></svg></b0-doc></body></html>');
    const b0doc = doc.html.children.find((c) => c.type === 'element' && c.name === 'body');
    const el = (b0doc as { children: Array<{ type: string; name?: string }> }).children.find((c) => c.name === 'b0-doc') as Parameters<typeof serializeChildren>[0];
    const html = serializeChildren(el);
    expect(html).toBe('<p>a</p><svg></svg>');
  });

  it('escapes text and attribute values', () => {
    const r = check(file('<p title="a &quot;b&quot; &lt;c&gt;">1 &lt; 2 &amp; 3</p>'));
    expect(r.ok).toBe(true);
    expect(serializeChildren(r.doc!)).toContain('<p title="a &quot;b&quot; &lt;c&gt;">1 &lt; 2 &amp; 3</p>');
  });
});

describe('snapshot', () => {
  it('writes initial values, hides false conditions and applies class + attribute bindings', () => {
    const r = check(
      file(
        '<b0-slider name="n" label="N" min="0" max="10" value="4" format="int"></b0-slider>' +
          '<p>n is <b0-value expr="n * 2" format="int"></b0-value></p>' +
          '<p data-b0-when="n > 5">big</p>' +
          SVG('<rect x="0" y="0" width="1" height="1" class="b0-fill-surface" data-b0-class="b0-fill-accent: n == 4" data-b0-bind-width="n / 2"/><g data-b0-translate="n, 0"></g>'),
      ),
    );
    expect(r.ok).toBe(true);
    const html = serializeChildren(snapshot(r.doc!, r.model!));
    expect(html).toContain('<b0-slider name="n" label="N" min="0" max="10" value="4" format="int">N: 4</b0-slider>');
    expect(html).toContain('<b0-value expr="n * 2" format="int">8</b0-value>');
    expect(html).toContain('<p data-b0-when="n &gt; 5" hidden="">big</p>');
    expect(html).toMatch(/class="b0-fill-accent"[^>]*data-b0-base-class="b0-fill-surface"|data-b0-base-class="b0-fill-surface"[^>]*class="b0-fill-accent"/);
    expect(html).toContain('width="2"');
    expect(html).toContain('transform="translate(4 0)"');
  });
});
