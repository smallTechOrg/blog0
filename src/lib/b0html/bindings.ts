// What the data-b0-* bindings (spec/b0html/format-v1.md §8) do to one element for a given set of
// values. Pure: the server snapshot applies it to the parsed tree, the runtime to the live DOM —
// so a page looks the same before and after the runtime takes over.

import { evaluate, isTrue, parseExpr, splitTopLevel, type Expr, type Value } from './expr';
import { formatValue, parseFormat } from './format';
import { BIND_PREFIX, CLASSES } from './spec';

export type Env = (name: string) => Value | undefined;

const parsed = new Map<string, Expr | null>();

/** Parses (and caches) an expression; null when it does not parse (the validator already reported it). */
export function compiled(src: string): Expr | null {
  let e = parsed.get(src);
  if (e === undefined) {
    try {
      e = parseExpr(src);
    } catch {
      e = null;
    }
    if (parsed.size > 5000) parsed.clear();
    parsed.set(src, e);
  }
  return e;
}

export function evalSrc(src: string | null, env: Env, fallback: Value = NaN): Value {
  if (src === null) return fallback;
  const e = compiled(src);
  return e ? evaluate(e, env) : NaN;
}

export function evalNum(src: string | null, env: Env, fallback = NaN): number {
  const v = evalSrc(src, env, fallback);
  return typeof v === 'number' ? v : NaN;
}

/** A number written into an SVG attribute: at most 4 decimals, no exponent noise. */
export function svgNum(n: number): string {
  const r = Math.round(n * 10000) / 10000;
  return Object.is(r, -0) ? '0' : String(r);
}

export interface Effects {
  /** data-b0-when result (undefined = no binding). */
  shown?: boolean;
  /** data-b0-text result. */
  text?: string;
  /** The class attribute after data-b0-class ('' = remove). */
  className?: string;
  /** Bound SVG attributes (non-finite results are left out: the element keeps its previous value). */
  attrs?: Array<[string, string]>;
  /** The composed transform of data-b0-translate/rotate/origin/scale. */
  transform?: string;
}

/** Applies data-b0-class pairs to the base classes: bound classes win over a same-family base class. */
export function boundClasses(base: string, spec: string, env: Env): string {
  let tokens = base.split(/\s+/).filter(Boolean);
  for (const pair of spec.split(';')) {
    const i = pair.indexOf(':');
    if (i < 0) continue;
    const cls = pair.slice(0, i).trim();
    if (!isTrue(evalSrc(pair.slice(i + 1).trim(), env, 0))) continue;
    const family = CLASSES[cls]?.family ?? null;
    if (family) tokens = tokens.filter((t) => CLASSES[t]?.family !== family);
    if (!tokens.includes(cls)) tokens.push(cls);
  }
  return tokens.join(' ');
}

/** The effects of every binding on an element. `get` reads an attribute (null when absent). */
export function bindingEffects(names: readonly string[], get: (name: string) => string | null, env: Env): Effects {
  const fx: Effects = {};
  const when = get('data-b0-when');
  if (when !== null) fx.shown = isTrue(evalSrc(when, env, 0));
  const text = get('data-b0-text');
  if (text !== null) fx.text = formatValue(evalSrc(text, env), parseFormat(get('data-b0-format')));
  const cls = get('data-b0-class');
  if (cls !== null) fx.className = boundClasses(get('data-b0-base-class') ?? get('class') ?? '', cls, env);

  for (const name of names) {
    if (!name.startsWith(BIND_PREFIX)) continue;
    const v = evalNum(get(name), env);
    if (Number.isFinite(v)) (fx.attrs ??= []).push([name.slice(BIND_PREFIX.length), svgNum(v)]);
  }

  const tr = get('data-b0-translate');
  const rot = get('data-b0-rotate');
  const sc = get('data-b0-scale');
  if (tr !== null || rot !== null || sc !== null) {
    const parts: string[] = [];
    if (tr !== null) {
      const [ex, ey] = splitTopLevel(tr);
      const x = evalNum(ex ?? null, env, 0);
      const y = evalNum(ey ?? null, env, 0);
      if (Number.isFinite(x) && Number.isFinite(y)) parts.push(`translate(${svgNum(x)} ${svgNum(y)})`);
    }
    if (rot !== null) {
      const r = evalNum(rot, env, 0);
      const origin = get('data-b0-origin');
      const [ox, oy] = origin !== null ? splitTopLevel(origin).map((p) => evalNum(p, env, 0)) : [0, 0];
      if (Number.isFinite(r)) parts.push(`rotate(${svgNum(r)} ${svgNum(Number.isFinite(ox) ? ox : 0)} ${svgNum(Number.isFinite(oy) ? oy : 0)})`);
    }
    if (sc !== null) {
      const s = evalNum(sc, env, 1);
      if (Number.isFinite(s)) parts.push(`scale(${svgNum(s)})`);
    }
    fx.transform = parts.join(' ');
  }
  return fx;
}

/** The text a b0-value shows. */
export function valueText(expr: string | null, format: string | null, env: Env): string {
  return formatValue(evalSrc(expr, env), parseFormat(format));
}
