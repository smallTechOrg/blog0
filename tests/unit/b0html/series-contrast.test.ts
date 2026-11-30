// Chart series colours (spec/b0html/format-v1.md §13 "Colours come only from tokens, so contrast
// holds in both themes"): every series colour is a graphical object, so it needs at least 3:1
// against the page background and the surface (WCAG 2.1 SC 1.4.11) in its theme.
import { describe, expect, it } from 'vitest';

import {
  B0_SERIES_DARK,
  B0_SERIES_LIGHT,
  B0_TOKENS_DARK,
  B0_TOKENS_LIGHT,
} from '@/lib/b0html/runtime/styles';

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe.each([
  ['light', B0_SERIES_LIGHT, B0_TOKENS_LIGHT],
  ['dark', B0_SERIES_DARK, B0_TOKENS_DARK],
] as const)('%s theme', (_, series, tokens) => {
  it.each(series.map((c, i) => [`s${i + 1}`, c]))('%s (%s) is at least 3:1 on bg and surface', (_, color) => {
    expect(contrast(color, tokens['--bg'])).toBeGreaterThanOrEqual(3);
    expect(contrast(color, tokens['--surface'])).toBeGreaterThanOrEqual(3);
  });
});
