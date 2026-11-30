// b0-chart (spec/b0html/format-v1.md §7.14): a hand-rolled SVG chart drawn from b0-series
// (functions of x, re-evaluated live) or one b0-data CSV table, with b0-mark lines, a legend, a
// hover/keyboard tooltip and a visually hidden data table for screen readers. Colours are the
// series tokens via b0-fill-*/b0-stroke-* classes, so charts follow the theme.

import { evalNum, svgNum } from '../bindings';
import { isTrue } from '../expr';
import { formatValue, parseFormat } from '../format';
import { parseCsv } from '../validate';
import { h, kids, on, type Rt } from './dom';

const W = 640;
const H = 340;
const MAX_POINTS = 2000;

interface Series {
  label: string;
  color: string;
  xs: number[];
  ys: number[];
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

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
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

export function renderChart(el: HTMLElement, rt: Rt): void {
  const type = el.getAttribute('type') ?? 'line';
  const label = el.getAttribute('label') ?? '';
  const xFmt = parseFormat(el.getAttribute('x-format'));
  const yFmt = parseFormat(el.getAttribute('y-format'));
  const xLabel = el.getAttribute('x-label');
  const yLabel = el.getAttribute('y-label');
  const seriesEls = kids(el, 'b0-series');
  const dataEl = kids(el, 'b0-data')[0] ?? null;
  const markEls = kids(el, 'b0-mark');
  const table = dataEl ? parseCsv(dataEl.textContent ?? '') : null;

  const title = h('p', { class: 'b0-chart__title', text: label });
  const legend = h('div', { class: 'b0-chart__legend', 'aria-hidden': 'true' });
  const box = h('div', { style: null });
  const tip = h('div', { class: 'b0-chart__tip', hidden: true, 'aria-hidden': 'true' });
  const sr = h('table', { class: 'b0-sr' });
  box.style.position = 'relative';
  box.append(tip);
  el.append(title, legend, box, sr);

  let current: Series[] = [];
  let geom: { x: (v: number) => number; y: (v: number) => number; plotL: number; plotR: number; plotT: number; plotB: number; xs: number[] } | null = null;
  let focusIndex = -1;

  const collect = (): Series[] => {
    if (table && typeof table !== 'string') {
      const xCol = table.columns.indexOf(el.getAttribute('x') ?? '');
      const yCols = (el.getAttribute('y') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      if (xCol < 0) return [];
      return yCols
        .map((c, i) => ({ c, i, j: table.columns.indexOf(c) }))
        .filter((s) => s.j >= 0)
        .map((s) => ({ label: s.c, color: `s${(s.i % 6) + 1}`, xs: table.rows.map((r) => r[xCol]), ys: table.rows.map((r) => r[s.j]) }));
    }
    const out: Series[] = [];
    seriesEls.forEach((s, i) => {
      const when = s.getAttribute('data-b0-when');
      if (when !== null && !isTrue(evalNum(when, rt.env, 0))) return;
      const from = evalNum(s.getAttribute('from'), rt.env);
      const to = evalNum(s.getAttribute('to'), rt.env);
      let step = evalNum(s.getAttribute('step'), rt.env, (to - from) / 100);
      if (![from, to].every(Number.isFinite)) return;
      if (!(step > 0) || !Number.isFinite(step)) step = (to - from) / 100 || 1;
      const lo = Math.min(from, to);
      const hi = Math.max(from, to);
      if ((hi - lo) / step + 1 > MAX_POINTS) step = (hi - lo) / (MAX_POINTS - 1);
      const expr = s.getAttribute('expr');
      const xs: number[] = [];
      const ys: number[] = [];
      for (let k = 0; k < MAX_POINTS; k++) {
        const x = lo + k * step;
        if (x > hi + step * 1e-9) break;
        xs.push(x);
        ys.push(evalNum(expr, (n) => (n === 'x' ? x : rt.env(n))));
      }
      out.push({ label: s.getAttribute('label') ?? `Series ${i + 1}`, color: /^s[1-6]$/.test(s.getAttribute('color') ?? '') ? s.getAttribute('color')! : `s${(i % 6) + 1}`, xs, ys });
    });
    return out;
  };

  const draw = () => {
    current = collect();
    const marks = markEls
      .filter((m) => {
        const when = m.getAttribute('data-b0-when');
        return when === null || isTrue(evalNum(when, rt.env, 0));
      })
      .map((m) => ({ x: evalNum(m.getAttribute('x'), rt.env), label: m.getAttribute('label') ?? '' }))
      .filter((m) => Number.isFinite(m.x));

    const bars = type === 'bar';
    const allX = [...new Set(current.flatMap((s) => s.xs))].sort((a, b) => a - b);
    const finiteY = current.flatMap((s) => s.ys.filter(Number.isFinite));
    let yMin = Math.min(...finiteY, bars ? 0 : Infinity);
    let yMax = Math.max(...finiteY, bars ? 0 : -Infinity);
    const yMinSet = evalNum(el.getAttribute('y-min'), rt.env);
    const yMaxSet = evalNum(el.getAttribute('y-max'), rt.env);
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
    const plotR = W - 14;
    const plotT = 14;
    const plotB = H - 30 - (xLabel ? 18 : 0);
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
      xTicks = Number.isFinite(xMin) ? niceTicks(xMin, xMax, 6).filter((t) => t >= xMin - 1e-9 && t <= xMax + 1e-9) : [];
    }
    geom = { x: xPos, y: yPos, plotL, plotR, plotT, plotB, xs: allX };

    const parts: string[] = [];
    parts.push(`<svg class="b0-chart__svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}" tabindex="0">`);
    yTicks.forEach((t, i) => {
      const y = svgNum(yPos(t));
      parts.push(`<line class="b0-chart__grid" x1="${svgNum(plotL)}" x2="${plotR}" y1="${y}" y2="${y}"/>`);
      parts.push(`<text x="${svgNum(plotL - 8)}" y="${y}" text-anchor="end" dominant-baseline="middle">${esc(yTickText[i])}</text>`);
    });
    parts.push(`<line class="b0-chart__axis" x1="${svgNum(plotL)}" x2="${plotR}" y1="${svgNum(plotB)}" y2="${svgNum(plotB)}"/>`);
    for (const t of xTicks) {
      parts.push(`<text x="${svgNum(xPos(t))}" y="${svgNum(plotB + 17)}" text-anchor="middle">${esc(formatValue(t, xFmt))}</text>`);
    }
    if (xLabel) parts.push(`<text class="b0-axis-title" x="${svgNum((plotL + plotR) / 2)}" y="${H - 6}" text-anchor="middle">${esc(xLabel)}</text>`);
    if (yLabel) parts.push(`<text class="b0-axis-title" transform="rotate(-90)" x="${svgNum(-(plotT + plotB) / 2)}" y="14" text-anchor="middle">${esc(yLabel)}</text>`);

    const base = yPos(Math.max(yMin, Math.min(0, yMax)));
    current.forEach((s, si) => {
      if (bars) {
        const w = (band * 0.8) / current.length;
        s.xs.forEach((x, k) => {
          const y = s.ys[k];
          if (!Number.isFinite(y)) return;
          const left = xPos(x) - band * 0.4 + w * si;
          const top = Math.min(yPos(y), base);
          parts.push(`<rect class="b0-fill-${s.color}" x="${svgNum(left)}" y="${svgNum(top)}" width="${svgNum(Math.max(1, w - 2))}" height="${svgNum(Math.abs(base - yPos(y)))}" rx="2"/>`);
        });
        return;
      }
      if (type === 'scatter') {
        s.xs.forEach((x, k) => {
          if (Number.isFinite(s.ys[k])) parts.push(`<circle class="b0-fill-${s.color}" cx="${svgNum(xPos(x))}" cy="${svgNum(yPos(s.ys[k]))}" r="3.5"/>`);
        });
        return;
      }
      // line / area: break the path at non-finite points
      const segs: string[][] = [[]];
      s.xs.forEach((x, k) => {
        const y = s.ys[k];
        if (!Number.isFinite(y)) {
          if (segs[segs.length - 1].length) segs.push([]);
          return;
        }
        segs[segs.length - 1].push(`${svgNum(xPos(x))} ${svgNum(yPos(Math.max(Math.min(y, yMax * 4 - yMin * 3), yMin * 4 - yMax * 3)))}`);
      });
      for (const seg of segs.filter((g) => g.length)) {
        if (type === 'area') {
          const first = seg[0].split(' ')[0];
          const last = seg[seg.length - 1].split(' ')[0];
          parts.push(`<path class="b0-fill-${s.color}" fill-opacity="0.18" d="M${first} ${svgNum(base)} L${seg.join(' L')} L${last} ${svgNum(base)} Z"/>`);
        }
        parts.push(`<path class="b0-stroke-${s.color}" fill="none" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" d="M${seg.join(' L')}"/>`);
      }
    });
    if (!bars) {
      for (const m of marks) {
        const x = svgNum(xPos(m.x));
        parts.push(`<line class="b0-chart__mark" x1="${x}" x2="${x}" y1="${plotT}" y2="${svgNum(plotB)}"/>`);
        const anchor = xPos(m.x) > (plotL + plotR) / 2 ? 'end' : 'start';
        parts.push(`<text class="b0-chart__marklabel" x="${svgNum(xPos(m.x) + (anchor === 'end' ? -5 : 5))}" y="${plotT + 10}" text-anchor="${anchor}">${esc(m.label)}</text>`);
      }
    }
    parts.push(`<g class="b0-chart__hover"></g>`);
    parts.push(`<rect x="${svgNum(plotL)}" y="${plotT}" width="${svgNum(plotR - plotL)}" height="${svgNum(plotB - plotT)}" fill="transparent" class="b0-chart__hit"/>`);
    parts.push('</svg>');

    const old = box.querySelector('svg');
    const wrap = document.createElement('div');
    wrap.innerHTML = parts.join('');
    const svg = wrap.firstElementChild as SVGSVGElement;
    if (old) old.replaceWith(svg);
    else box.prepend(svg);
    bindHover(svg);

    legend.replaceChildren(
      ...current.map((s) => {
        const key = h('span', { class: 'b0-chart__key' });
        key.style.background = `var(--b0-${s.color})`;
        return h('span', {}, key, s.label);
      }),
    );
    legend.hidden = current.length < 2;

    // screen-reader table (up to 100 rows)
    const rows = allX.length > 100 ? allX.filter((_, i) => i % Math.ceil(allX.length / 100) === 0) : allX;
    sr.replaceChildren(
      h('caption', { text: label }),
      h('thead', {}, h('tr', {}, h('th', { text: xLabel ?? 'x' }), ...current.map((s) => h('th', { text: s.label })))),
      h(
        'tbody',
        {},
        ...rows.map((x) =>
          h(
            'tr',
            {},
            h('td', { text: formatValue(x, xFmt) }),
            ...current.map((s) => {
              const k = s.xs.indexOf(x);
              return h('td', { text: k >= 0 ? formatValue(s.ys[k], yFmt) : '—' });
            }),
          ),
        ),
      ),
    );
    if (focusIndex >= 0) showTip(svg, focusIndex);
  };

  const showTip = (svg: SVGSVGElement, i: number) => {
    if (!geom || !geom.xs.length) return;
    const x = geom.xs[Math.max(0, Math.min(geom.xs.length - 1, i))];
    const px = geom.x(x);
    const hover = svg.querySelector('.b0-chart__hover');
    if (!hover) return;
    const dots = current
      .map((s) => {
        const k = s.xs.indexOf(x);
        return k >= 0 && Number.isFinite(s.ys[k]) && type !== 'bar' ? `<circle class="b0-fill-${s.color} b0-stroke-bg" stroke-width="2" r="4.5" cx="${svgNum(px)}" cy="${svgNum(geom!.y(s.ys[k]))}"/>` : '';
      })
      .join('');
    hover.innerHTML = `<line class="b0-chart__rule" x1="${svgNum(px)}" x2="${svgNum(px)}" y1="${geom.plotT}" y2="${svgNum(geom.plotB)}"/>${dots}`;
    tip.replaceChildren(
      h('div', { text: `${xLabel ? xLabel + ' ' : ''}${formatValue(x, xFmt)}` }),
      ...current.map((s) => {
        const k = s.xs.indexOf(x);
        return h('div', { text: `${s.label}: ${k >= 0 ? formatValue(s.ys[k], yFmt) : '—'}` });
      }),
    );
    tip.hidden = false;
    const rect = svg.getBoundingClientRect();
    const scale = rect.width / W || 1;
    const left = px * scale;
    tip.style.top = `${geom.plotT * scale}px`;
    tip.style.left = left > rect.width / 2 ? '' : `${left + 12}px`;
    tip.style.right = left > rect.width / 2 ? `${rect.width - left + 12}px` : '';
  };
  const bindHover = (svg: SVGSVGElement) => {
    const g = geom;
    if (!g) return;
    const nearest = (clientX: number) => {
      const rect = svg.getBoundingClientRect();
      const px = ((clientX - rect.left) / (rect.width || 1)) * W;
      let best = 0;
      let bestD = Infinity;
      g.xs.forEach((x, i) => {
        const d = Math.abs(g.x(x) - px);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      return best;
    };
    svg.addEventListener('pointermove', (e) => {
      focusIndex = nearest(e.clientX);
      showTip(svg, focusIndex);
    });
    svg.addEventListener('pointerleave', () => {
      focusIndex = -1;
      tip.hidden = true;
      const hover = svg.querySelector('.b0-chart__hover');
      if (hover) hover.innerHTML = '';
    });
    svg.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      focusIndex = Math.max(0, Math.min(g.xs.length - 1, (focusIndex < 0 ? 0 : focusIndex) + (e.key === 'ArrowRight' ? 1 : -1)));
      showTip(svg, focusIndex);
    });
    svg.addEventListener('blur', () => {
      focusIndex = -1;
      tip.hidden = true;
    });
  };

  rt.onUpdate(draw);
  on(rt, window, 'resize', () => {
    if (focusIndex >= 0) {
      const svg = box.querySelector('svg');
      if (svg) showTip(svg as SVGSVGElement, focusIndex);
    }
  });
}
