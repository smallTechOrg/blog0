// blog0 HTML v1 display formats (spec/b0html/format-v1.md §9). Pure + isomorphic.

import type { Value } from './expr';

export type FormatSpec =
  | { kind: 'number'; digits: number | null }
  | { kind: 'percent'; digits: number }
  | { kind: 'currency'; code: string; digits: number | null }
  | { kind: 'compact' };

const DIGITS = /^[0-6]$/;

/** Parses a format string; null when invalid. */
export function parseFormat(src: string | null | undefined): FormatSpec | null {
  const s = (src ?? '').trim();
  if (s === '' || s === 'number') return { kind: 'number', digits: null };
  if (s === 'int') return { kind: 'number', digits: 0 };
  if (s === 'compact') return { kind: 'compact' };
  if (s === 'percent') return { kind: 'percent', digits: 0 };
  const parts = s.split(':');
  if (parts[0] === 'number' && parts.length === 2 && DIGITS.test(parts[1])) return { kind: 'number', digits: Number(parts[1]) };
  if (parts[0] === 'percent' && parts.length === 2 && DIGITS.test(parts[1])) return { kind: 'percent', digits: Number(parts[1]) };
  if (parts[0] === 'currency' && (parts.length === 2 || parts.length === 3) && /^[A-Z]{3}$/.test(parts[1])) {
    if (parts.length === 3 && !DIGITS.test(parts[2])) return null;
    return { kind: 'currency', code: parts[1], digits: parts.length === 3 ? Number(parts[2]) : null };
  }
  return null;
}

const cache = new Map<string, Intl.NumberFormat>();

function nf(locale: string, key: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const k = locale + '|' + key;
  let f = cache.get(k);
  if (!f) {
    f = new Intl.NumberFormat(locale, options);
    cache.set(k, f);
  }
  return f;
}

export const NOT_A_NUMBER = '—';

/** Formats a value for display. Texts show as they are; non-finite numbers show "—". */
export function formatValue(v: Value, spec: FormatSpec | null, locale = 'en-US'): string {
  if (typeof v === 'string') return v;
  if (!Number.isFinite(v)) return NOT_A_NUMBER;
  const f = spec ?? { kind: 'number', digits: null };
  // -0 → 0
  const value = Object.is(v, -0) ? 0 : v;
  switch (f.kind) {
    case 'number':
      return f.digits === null
        ? nf(locale, 'n', { maximumFractionDigits: 2 }).format(value)
        : nf(locale, 'n' + f.digits, { minimumFractionDigits: f.digits, maximumFractionDigits: f.digits }).format(value);
    case 'percent':
      return nf(locale, 'p' + f.digits, { style: 'percent', minimumFractionDigits: f.digits, maximumFractionDigits: f.digits }).format(value);
    case 'currency': {
      const opts: Intl.NumberFormatOptions = { style: 'currency', currency: f.code };
      if (f.digits !== null) {
        opts.minimumFractionDigits = f.digits;
        opts.maximumFractionDigits = f.digits;
      }
      return nf(locale, 'c' + f.code + (f.digits ?? ''), opts).format(value);
    }
    case 'compact':
      return nf(locale, 'k', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
  }
}
