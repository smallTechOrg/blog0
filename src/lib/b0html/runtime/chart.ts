// b0-chart in the browser (spec/b0html/format-v1.md §7.14). The picture itself comes from the
// shared, pure drawChart (../chart.ts) — the same one the server snapshot uses, so a chart looks
// identical before and after the runtime takes over. This file replaces the snapshot's static
// parts, redraws on every value change, and adds the hover/keyboard tooltip.

import { svgNum } from '../bindings';
import { drawChart, el as node, type ChartGeom, type ChartSeries, type ChartSource } from '../chart';
import { formatValue, parseFormat } from '../format';
import { serializeChildren } from '../serialize';
import { h, on, type Rt } from './dom';

export { niceTicks } from '../chart';

const W = 640;

function domSource(el: HTMLElement): ChartSource {
  return {
    attr: (n) => el.getAttribute(n),
    children: Array.from(el.children)
      .filter((c) => !c.hasAttribute('data-b0-ssr'))
      .map((c) => ({ tag: c.localName, attr: (n: string) => c.getAttribute(n), text: c.textContent ?? '' })),
  };
}

export function renderChart(el: HTMLElement, rt: Rt): void {
  const type = el.getAttribute('type') ?? 'line';
  const xFmt = parseFormat(el.getAttribute('x-format'));
  const yFmt = parseFormat(el.getAttribute('y-format'));
  const xLabel = el.getAttribute('x-label');
  // The server snapshot's static chart goes; the live one takes its place.
  for (const c of Array.from(el.children)) if (c.hasAttribute('data-b0-ssr')) c.remove();
  const src = domSource(el);
  const tip = h('div', { class: 'b0-chart__tip', hidden: true, 'aria-hidden': 'true' });

  let current: ChartSeries[] = [];
  let geom: ChartGeom | null = null;
  let focusIndex = -1;
  let shown: Element[] = [];

  const draw = () => {
    const d = drawChart(src, rt.env);
    current = d.series;
    geom = d.geom;
    const wrap = document.createElement('div');
    wrap.innerHTML = serializeChildren(node('div', {}, d.parts));
    for (const n of shown) n.remove();
    shown = Array.from(wrap.children);
    el.append(...shown);
    const box = el.querySelector(':scope > .b0-chart__box');
    const svg = box?.querySelector('svg') as SVGSVGElement | null;
    if (!box || !svg) return;
    box.append(tip);
    bindHover(svg);
    if (focusIndex >= 0) showTip(svg, focusIndex);
    else tip.hidden = true;
  };

  const showTip = (svg: SVGSVGElement, i: number) => {
    if (!geom || !geom.xs.length) return;
    const x = geom.xs[Math.max(0, Math.min(geom.xs.length - 1, i))];
    const hover = svg.querySelector('.b0-chart__hover');
    if (!hover) return;
    const rows = current.map((s) => {
      const k = s.xs.indexOf(x);
      return h('div', { text: `${s.label}: ${k >= 0 ? formatValue(s.ys[k], yFmt) : '—'}` });
    });
    const rect = svg.getBoundingClientRect();
    const scale = rect.width / W || 1;
    if (geom.labels) {
      // bars by category: highlight the row, tip beside it
      const cy = geom.y(x);
      hover.innerHTML = `<rect class="b0-chart__band" x="0" width="${W}" y="${svgNum(cy - geom.row / 2)}" height="${svgNum(geom.row)}"/>`;
      tip.replaceChildren(h('div', { text: geom.labels[x] ?? '' }), ...rows);
      tip.hidden = false;
      tip.style.top = `${(cy + geom.row / 2) * scale + 4}px`;
      tip.style.left = '';
      tip.style.right = '12px';
      return;
    }
    const px = geom.x(x);
    const dots = current
      .map((s) => {
        const k = s.xs.indexOf(x);
        return k >= 0 && Number.isFinite(s.ys[k]) && type !== 'bar'
          ? `<circle class="b0-fill-${s.color} b0-stroke-bg" stroke-width="2" r="4.5" cx="${svgNum(px)}" cy="${svgNum(geom!.y(s.ys[k]))}"/>`
          : '';
      })
      .join('');
    hover.innerHTML = `<line class="b0-chart__rule" x1="${svgNum(px)}" x2="${svgNum(px)}" y1="${geom.plotT}" y2="${svgNum(geom.plotB)}"/>${dots}`;
    tip.replaceChildren(h('div', { text: `${xLabel ? xLabel + ' ' : ''}${formatValue(x, xFmt)}` }), ...rows);
    tip.hidden = false;
    const left = px * scale;
    tip.style.top = `${geom.plotT * scale}px`;
    tip.style.left = left > rect.width / 2 ? '' : `${left + 12}px`;
    tip.style.right = left > rect.width / 2 ? `${rect.width - left + 12}px` : '';
  };
  const bindHover = (svg: SVGSVGElement) => {
    const g = geom;
    if (!g) return;
    const nearest = (e: PointerEvent) => {
      const rect = svg.getBoundingClientRect();
      const scale = W / (rect.width || 1);
      // by row for bars by category, by x otherwise
      const p = g.labels ? (e.clientY - rect.top) * scale : (e.clientX - rect.left) * scale;
      const at = g.labels ? g.y : g.x;
      let best = 0;
      let bestD = Infinity;
      g.xs.forEach((x, i) => {
        const d = Math.abs(at(x) - p);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      return best;
    };
    svg.addEventListener('pointermove', (e) => {
      focusIndex = nearest(e);
      showTip(svg, focusIndex);
    });
    svg.addEventListener('pointerleave', () => {
      focusIndex = -1;
      tip.hidden = true;
      const hover = svg.querySelector('.b0-chart__hover');
      if (hover) hover.innerHTML = '';
    });
    svg.addEventListener('keydown', (e) => {
      const back = e.key === 'ArrowLeft' || (g.labels !== null && e.key === 'ArrowUp');
      const fwd = e.key === 'ArrowRight' || (g.labels !== null && e.key === 'ArrowDown');
      if (!back && !fwd) return;
      e.preventDefault();
      focusIndex = Math.max(
        0,
        Math.min(g.xs.length - 1, (focusIndex < 0 ? 0 : focusIndex) + (fwd ? 1 : -1)),
      );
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
      const svg = el.querySelector(':scope > .b0-chart__box svg');
      if (svg) showTip(svg as SVGSVGElement, focusIndex);
    }
  });
}
