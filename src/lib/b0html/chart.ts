// b0-chart drawing (spec/b0html/format-v1.md §7.14), pure: the same picture for the server snapshot
// (readers without JavaScript see the chart at its initial values) and for the runtime, which
// redraws it on every change and adds the tooltip. The output is a b0html tree serialised by the
// allow-listing serialiser, so nothing here can emit markup the browser would run.

import { evalNum, svgNum, type Env } from './bindings';
import { isTrue } from './expr';
import { formatValue, parseFormat } from './format';
import type { B0Element, B0Node } from './tree';
import { parseCsv } from './validate';

export const CHART_W = 640;
export const CHART_H = 340;
const MAX_POINTS = 2000;
const SERIES_COLOR = /^s[1-6]$/;

/** What the chart reads from its element: works over the parsed tree and over the live DOM. */
export interface ChartSource {
  attr(name: string): string | null;
  children: Array<{ tag: string; attr(name: string): string | null; text: string }>;
}

export interface ChartSeries {
  label: string;
  color: string;
  xs: number[];
  ys: number[];
}

export interface ChartGeom {
  x: (v: number) => number;
  y: (v: number) => number;
  plotL: number;
  plotR: number;
  plotT: number;
  plotB: number;
  xs: number[];
  /** Category labels (a bar chart with text in its x column, drawn as horizontal bars), else null. */
  labels: string[] | null;
  /** Horizontal bars: the height of one category row. */
  row: number;
}

export interface ChartDrawing {
  series: ChartSeries[];
  geom: ChartGeom;
  /** The `<svg>` (with an empty `g.b0-chart__hover` for the runtime's tooltip dots). */
  svg: B0Element;
  /** title, legend, box (svg), screen-reader table: the static chart. */
  parts: B0Element[];
}

export function el(
  name: string,
  attrs: Record<string, string | number | null | undefined> = {},
  children: Array<B0Node | string> = [],
  ns: 'html' | 'svg' = 'html',
): B0Element {
  return {
    type: 'element',
    name,
    ns,
    attrs: Object.entries(attrs)
      .filter(([, v]) => v !== null && v !== undefined)
      .map(([name, value]) => ({ name, value: String(value) })),
    children: children.map((c) => (typeof c === 'string' ? { type: 'text', value: c } : c)),
    line: null,
    col: null,
  };
}
const s = (
  name: string,
  attrs: Record<string, string | number | null | undefined> = {},
  children: Array<B0Node | string> = [],
) => el(name, attrs, children, 'svg');

/** "Nice" tick values covering [lo, hi] (≈ count ticks). */
export function niceTicks(lo: number, hi: number, count = 5): number[] {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [];
  if (lo === hi) {
    const pad = lo === 0 ? 1 : Math.abs(lo) * 0.1;
    lo -= pad;
    hi += pad;
  }
  const raw = (hi - lo) / Math.max(1, count);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm >= 7.5 ? 10 : norm >= 3.5 ? 5 : norm >= 1.5 ? 2 : 1) * mag;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step)
    out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

const shown = (when: string | null, env: Env) => when === null || isTrue(evalNum(when, env, 0));

function collect(src: ChartSource, env: Env): { series: ChartSeries[]; labels: string[] | null } {
  const data = src.children.find((c) => c.tag === 'b0-data');
  if (data) {
    const table = parseCsv(data.text, src.attr('type') === 'bar' ? src.attr('x') : null);
    if (typeof table === 'string') return { series: [], labels: null };
    const xCol = table.columns.indexOf(src.attr('x') ?? '');
    if (xCol < 0) return { series: [], labels: null };
    const labels = table.labels;
    const names = (src.attr('y-labels') ?? '').split(',').map((n) => n.trim());
    const series = (src.attr('y') ?? '')
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean)
      .map((c, i) => ({ c, i, j: table.columns.indexOf(c) }))
      .filter((x) => x.j >= 0)
      .map((x) => ({
        label: names[x.i] || x.c,
        color: `s${(x.i % 6) + 1}`,
        // categories are indexed 0…n-1 in document order
        xs: labels ? labels.map((_, i) => i) : table.rows.map((r) => r[xCol]),
        ys: table.rows.map((r) => r[x.j]),
      }));
    return { series, labels };
  }
  const out: ChartSeries[] = [];
  src.children
    .filter((c) => c.tag === 'b0-series')
    .forEach((c, i) => {
      if (!shown(c.attr('data-b0-when'), env)) return;
      const from = evalNum(c.attr('from'), env);
      const to = evalNum(c.attr('to'), env);
      if (![from, to].every(Number.isFinite)) return;
      let step = evalNum(c.attr('step'), env, (to - from) / 100);
      if (!(step > 0) || !Number.isFinite(step)) step = Math.abs(to - from) / 100 || 1;
      const lo = Math.min(from, to);
      const hi = Math.max(from, to);
      if ((hi - lo) / step + 1 > MAX_POINTS) step = (hi - lo) / (MAX_POINTS - 1);
      const expr = c.attr('expr');
      const xs: number[] = [];
      const ys: number[] = [];
      for (let k = 0; k < MAX_POINTS; k++) {
        const x = lo + k * step;
        if (x > hi + step * 1e-9) break;
        xs.push(x);
        ys.push(evalNum(expr, (n) => (n === 'x' ? x : env(n))));
      }
      const color = c.attr('color') ?? '';
      out.push({
        label: c.attr('label') ?? `Series ${i + 1}`,
        color: SERIES_COLOR.test(color) ? color : `s${(i % 6) + 1}`,
        xs,
        ys,
      });
    });
  return { series: out, labels: null };
}

/** At most `max` characters, with an ellipsis when cut. */
function clip(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, Math.max(1, max - 1)).trimEnd() + '…';
}

/** A category label on at most two lines of `width` characters, broken at spaces. */
function wrap2(text: string, width: number): string[] {
  if (text.length <= width) return [text];
  const cut = text.lastIndexOf(' ', width);
  if (cut <= 0) return [clip(text, width)];
  return [text.slice(0, cut), clip(text.slice(cut + 1), width)];
}

const LABEL_WIDTH = 26;

/**
 * A bar chart by category (text labels in the x column): horizontal bars, one row per category,
 * labels down the left, the value axis along the bottom. Tall enough for every row.
 */
function categoryBars(
  series: ChartSeries[],
  labels: string[],
  yFmt: ReturnType<typeof parseFormat>,
  yLabel: string | null,
  yMinSet: number,
  yMaxSet: number,
): { kids: B0Element[]; geom: ChartGeom; height: number } {
  const n = labels.length;
  const lines = labels.map((l) => wrap2(l, LABEL_WIDTH));
  const twoLine = lines.some((l) => l.length > 1);
  const row = Math.max(twoLine ? 36 : 26, 10 + 12 * series.length);
  const labelChars = Math.max(...lines.flat().map((l) => l.length));
  const plotL = 14 + Math.max(40, labelChars * 6.4);
  const plotR = CHART_W - 14;
  const plotT = 8;
  const plotB = plotT + n * row;
  const height = plotB + 26 + (yLabel ? 18 : 0);

  const finite = series.flatMap((x) => x.ys.filter(Number.isFinite));
  let lo = Number.isFinite(yMinSet) ? yMinSet : Math.min(0, ...finite);
  let hi = Number.isFinite(yMaxSet) ? yMaxSet : Math.max(0, ...finite);
  let ticks = niceTicks(lo, hi);
  if (!Number.isFinite(yMaxSet) && ticks.length) hi = Math.max(hi, ticks[ticks.length - 1]);
  if (!Number.isFinite(yMinSet) && ticks.length) lo = Math.min(lo, ticks[0]);
  if (lo === hi) hi = lo + 1;
  ticks = ticks.filter((t) => t >= lo - 1e-9 && t <= hi + 1e-9);
  const vPos = (v: number) => plotL + ((v - lo) / (hi - lo)) * (plotR - plotL);
  const rowTop = (i: number) => plotT + i * row;

  const kids: B0Element[] = [];
  for (const t of ticks) {
    const x = svgNum(vPos(t));
    kids.push(s('line', { class: 'b0-chart__grid', x1: x, x2: x, y1: plotT, y2: svgNum(plotB) }));
    kids.push(s('text', { x, y: svgNum(plotB + 17), 'text-anchor': 'middle' }, [formatValue(t, yFmt)]));
  }
  if (yLabel) kids.push(s('text', { class: 'b0-axis-title', x: svgNum((plotL + plotR) / 2), y: height - 6, 'text-anchor': 'middle' }, [yLabel]));
  const zero = vPos(Math.max(lo, Math.min(0, hi)));
  kids.push(s('line', { class: 'b0-chart__axis', x1: svgNum(zero), x2: svgNum(zero), y1: plotT, y2: svgNum(plotB) }));
  labels.forEach((l, i) => {
    const ls = lines[i];
    const x = svgNum(plotL - 8);
    const mid = rowTop(i) + row / 2;
    const shown = ls.join(' ');
    const title = shown === l ? [] : [s('title', {}, [l])];
    const attrs = { class: 'b0-chart__cat', x, 'text-anchor': 'end', 'dominant-baseline': 'middle' };
    if (ls.length === 1) kids.push(s('text', { ...attrs, y: svgNum(mid) }, [...title, ls[0]]));
    else kids.push(s('text', { ...attrs, y: svgNum(mid - 7) }, [...title, s('tspan', { x, y: svgNum(mid - 7) }, [ls[0]]), s('tspan', { x, y: svgNum(mid + 7) }, [ls[1]])]));
  });
  const bar = (row - 8) / Math.max(1, series.length);
  series.forEach((sr, si) => {
    sr.ys.forEach((v, i) => {
      if (!Number.isFinite(v) || v === 0) return; // a zero draws nothing (the table still lists it)
      const x0 = Math.min(vPos(v), zero);
      kids.push(s('rect', { class: `b0-fill-${sr.color}`, x: svgNum(x0), y: svgNum(rowTop(i) + 4 + bar * si), width: svgNum(Math.max(1, Math.abs(vPos(v) - zero))), height: svgNum(Math.max(1, bar - 2)), rx: 2 }));
    });
  });
  const geom: ChartGeom = { x: vPos, y: (i: number) => rowTop(i) + row / 2, plotL, plotR, plotT, plotB, xs: labels.map((_, i) => i), labels, row };
  return { kids, geom, height };
}

/** Draws the chart at the given values. */
export function drawChart(src: ChartSource, env: Env): ChartDrawing {
  const type = src.attr('type') ?? 'line';
  const label = src.attr('label') ?? '';
  const xFmt = parseFormat(src.attr('x-format'));
  const yFmt = parseFormat(src.attr('y-format'));
  const xLabel = src.attr('x-label');
  const yLabel = src.attr('y-label');
  const { series, labels } = collect(src, env);
  if (labels && type === 'bar') {
    const cat = categoryBars(series, labels, yFmt, yLabel, evalNum(src.attr('y-min'), env), evalNum(src.attr('y-max'), env));
    return finish(label, xLabel, (x) => labels[x] ?? '', yFmt, series, cat.geom.xs, cat.kids, cat.geom, cat.height);
  }
  const marks = src.children
    .filter((c) => c.tag === 'b0-mark' && shown(c.attr('data-b0-when'), env))
    .map((c) => ({ x: evalNum(c.attr('x'), env), label: c.attr('label') ?? '' }))
    .filter((m) => Number.isFinite(m.x));

  const bars = type === 'bar';
  const allX = [...new Set(series.flatMap((x) => x.xs))].sort((a, b) => a - b);
  const finiteY = series.flatMap((x) => x.ys.filter(Number.isFinite));
  let yMin = Math.min(...finiteY, bars ? 0 : Infinity);
  let yMax = Math.max(...finiteY, bars ? 0 : -Infinity);
  const yMinSet = evalNum(src.attr('y-min'), env);
  const yMaxSet = evalNum(src.attr('y-max'), env);
  if (Number.isFinite(yMinSet)) yMin = yMinSet;
  if (Number.isFinite(yMaxSet)) yMax = yMaxSet;
  if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) {
    yMin = 0;
    yMax = 1;
  }
  let yTicks = niceTicks(yMin, yMax);
  if (!Number.isFinite(yMaxSet) && yTicks.length) yMax = Math.max(yMax, yTicks[yTicks.length - 1]);
  if (!Number.isFinite(yMinSet) && yTicks.length) yMin = Math.min(yMin, yTicks[0]);
  if (yMin === yMax) yMax = yMin + 1;
  yTicks = yTicks.filter((t) => t >= yMin - 1e-9 && t <= yMax + 1e-9);

  const yTickText = yTicks.map((t) => formatValue(t, yFmt));
  const plotL = 14 + Math.max(24, ...yTickText.map((t) => t.length * 6.8)) + (yLabel ? 16 : 0);
  const plotR = CHART_W - 14;
  const plotT = 14;
  const plotB = CHART_H - 30 - (xLabel ? 18 : 0);
  const yPos = (v: number) => plotB - ((v - yMin) / (yMax - yMin)) * (plotB - plotT);

  let xPos: (v: number) => number;
  let band = 0;
  let xTicks: number[];
  if (bars) {
    band = (plotR - plotL) / Math.max(1, allX.length);
    xPos = (v: number) => plotL + band * (allX.indexOf(v) + 0.5);
    const every = Math.max(1, Math.ceil(allX.length / 10));
    xTicks = allX.filter((_, i) => i % every === 0);
  } else {
    const xMin = Math.min(...allX, ...marks.map((m) => m.x));
    const xMax = Math.max(...allX, ...marks.map((m) => m.x));
    const span = xMax - xMin || 1;
    xPos = (v: number) => plotL + ((v - xMin) / span) * (plotR - plotL);
    xTicks = Number.isFinite(xMin)
      ? niceTicks(xMin, xMax, 6).filter((t) => t >= xMin - 1e-9 && t <= xMax + 1e-9)
      : [];
  }
  const geom: ChartGeom = { x: xPos, y: yPos, plotL, plotR, plotT, plotB, xs: allX, labels: null, row: 0 };

  const kids: B0Element[] = [];
  yTicks.forEach((t, i) => {
    const y = svgNum(yPos(t));
    kids.push(s('line', { class: 'b0-chart__grid', x1: svgNum(plotL), x2: plotR, y1: y, y2: y }));
    kids.push(
      s('text', { x: svgNum(plotL - 8), y, 'text-anchor': 'end', 'dominant-baseline': 'middle' }, [
        yTickText[i],
      ]),
    );
  });
  kids.push(
    s('line', {
      class: 'b0-chart__axis',
      x1: svgNum(plotL),
      x2: plotR,
      y1: svgNum(plotB),
      y2: svgNum(plotB),
    }),
  );
  for (const t of xTicks)
    kids.push(
      s('text', { x: svgNum(xPos(t)), y: svgNum(plotB + 17), 'text-anchor': 'middle' }, [
        formatValue(t, xFmt),
      ]),
    );
  if (xLabel)
    kids.push(
      s(
        'text',
        { class: 'b0-axis-title', x: svgNum((plotL + plotR) / 2), y: CHART_H - 6, 'text-anchor': 'middle' },
        [xLabel],
      ),
    );
  if (yLabel)
    kids.push(
      s(
        'text',
        {
          class: 'b0-axis-title',
          transform: 'rotate(-90)',
          x: svgNum(-(plotT + plotB) / 2),
          y: 14,
          'text-anchor': 'middle',
        },
        [yLabel],
      ),
    );

  const base = yPos(Math.max(yMin, Math.min(0, yMax)));
  series.forEach((sr, si) => {
    if (bars) {
      const w = (band * 0.8) / series.length;
      sr.xs.forEach((x, k) => {
        const y = sr.ys[k];
        if (!Number.isFinite(y)) return;
        const top = Math.min(yPos(y), base);
        kids.push(
          s('rect', {
            class: `b0-fill-${sr.color}`,
            x: svgNum(xPos(x) - band * 0.4 + w * si),
            y: svgNum(top),
            width: svgNum(Math.max(1, w - 2)),
            height: svgNum(Math.abs(base - yPos(y))),
            rx: 2,
          }),
        );
      });
      return;
    }
    if (type === 'scatter') {
      sr.xs.forEach((x, k) => {
        if (Number.isFinite(sr.ys[k]))
          kids.push(
            s('circle', {
              class: `b0-fill-${sr.color}`,
              cx: svgNum(xPos(x)),
              cy: svgNum(yPos(sr.ys[k])),
              r: 3.5,
            }),
          );
      });
      return;
    }
    // line / area: break the path at non-finite points; clamp far-off values to keep paths sane
    const segs: string[][] = [[]];
    sr.xs.forEach((x, k) => {
      const y = sr.ys[k];
      if (!Number.isFinite(y)) {
        if (segs[segs.length - 1].length) segs.push([]);
        return;
      }
      segs[segs.length - 1].push(
        `${svgNum(xPos(x))} ${svgNum(yPos(Math.max(Math.min(y, yMax * 4 - yMin * 3), yMin * 4 - yMax * 3)))}`,
      );
    });
    for (const seg of segs.filter((g) => g.length)) {
      if (type === 'area') {
        const first = seg[0].split(' ')[0];
        const last = seg[seg.length - 1].split(' ')[0];
        kids.push(
          s('path', {
            class: `b0-fill-${sr.color}`,
            'fill-opacity': '0.18',
            d: `M${first} ${svgNum(base)} L${seg.join(' L')} L${last} ${svgNum(base)} Z`,
          }),
        );
      }
      kids.push(
        s('path', {
          class: `b0-stroke-${sr.color}`,
          fill: 'none',
          'stroke-width': '2.5',
          'stroke-linejoin': 'round',
          'stroke-linecap': 'round',
          d: `M${seg.join(' L')}`,
        }),
      );
    }
  });
  if (!bars) {
    for (const m of marks) {
      const x = svgNum(xPos(m.x));
      kids.push(s('line', { class: 'b0-chart__mark', x1: x, x2: x, y1: plotT, y2: svgNum(plotB) }));
      const end = xPos(m.x) > (plotL + plotR) / 2;
      kids.push(
        s(
          'text',
          {
            class: 'b0-chart__marklabel',
            x: svgNum(xPos(m.x) + (end ? -5 : 5)),
            y: plotT + 10,
            'text-anchor': end ? 'end' : 'start',
          },
          [m.label],
        ),
      );
    }
  }
  return finish(label, xLabel, (x) => formatValue(x, xFmt), yFmt, series, allX, kids, geom, CHART_H);
}

/** The hover layer, the svg, legend and screen-reader table around the drawn marks. */
function finish(
  label: string,
  xLabel: string | null,
  xText: (x: number) => string,
  yFmt: ReturnType<typeof parseFormat>,
  series: ChartSeries[],
  allX: number[],
  kids: B0Element[],
  geom: ChartGeom,
  height: number,
): ChartDrawing {
  const { plotL, plotR, plotT, plotB } = geom;
  // the hover layer: behind the bars for categories (a row highlight), on top otherwise
  if (geom.labels) kids.unshift(s('g', { class: 'b0-chart__hover' }));
  else kids.push(s('g', { class: 'b0-chart__hover' }));
  kids.push(
    s('rect', {
      class: 'b0-chart__hit',
      x: svgNum(plotL),
      y: plotT,
      width: svgNum(plotR - plotL),
      height: svgNum(plotB - plotT),
      fill: 'transparent',
    }),
  );
  const svg = s(
    'svg',
    {
      class: 'b0-chart__svg',
      viewBox: `0 0 ${CHART_W} ${svgNum(height)}`,
      role: 'img',
      'aria-label': label,
      tabindex: 0,
    },
    kids,
  );

  // only allow-listed HTML here (the serialiser drops anything else, e.g. div)
  const legend = el(
    'p',
    { class: 'b0-chart__legend', 'aria-hidden': 'true', hidden: series.length < 2 ? '' : null },
    series.map((x) => el('span', {}, [el('span', { class: `b0-chart__key b0-key-${x.color}` }), x.label])),
  );
  // screen-reader table (up to 100 rows)
  const rows = allX.length > 100 ? allX.filter((_, i) => i % Math.ceil(allX.length / 100) === 0) : allX;
  const table = el('table', { class: 'b0-sr' }, [
    el('caption', {}, [label]),
    el('thead', {}, [
      el('tr', {}, [el('th', {}, [xLabel ?? 'x']), ...series.map((x) => el('th', {}, [x.label]))]),
    ]),
    el(
      'tbody',
      {},
      rows.map((x) =>
        el('tr', {}, [
          el('td', {}, [xText(x)]),
          ...series.map((sr) => {
            const k = sr.xs.indexOf(x);
            return el('td', {}, [k >= 0 ? formatValue(sr.ys[k], yFmt) : '—']);
          }),
        ]),
      ),
    ),
  ]);
  const parts = [
    el('p', { class: 'b0-chart__title' }, [label]),
    legend,
    el('span', { class: 'b0-chart__box' }, [svg]),
    table,
  ];
  return { series, geom, svg, parts };
}
