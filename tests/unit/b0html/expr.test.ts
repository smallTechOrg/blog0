// blog0 HTML v1 expressions and formats (spec/b0html/format-v1.md §6, §9).
import { describe, expect, it } from 'vitest';

import { evaluate, ExprError, parseExpr, splitTopLevel, typeOf, type Value } from '@/lib/b0html/expr';
import { formatValue, parseFormat } from '@/lib/b0html/format';

const ev = (src: string, env: Record<string, Value> = {}) => evaluate(parseExpr(src), (n) => env[n]);

describe('expressions', () => {
  it('precedence: ^ binds tighter than unary minus, right-associative', () => {
    expect(ev('-2^2')).toBe(-4);
    expect(ev('2^3^2')).toBe(512);
    expect(ev('2^-1')).toBe(0.5);
    expect(ev('1 + 2 * 3 % 4')).toBe(3);
  });
  it('comparisons and logic give 1 / 0', () => {
    expect(ev('3 > 2 and not (1 == 2)')).toBe(1);
    expect(ev('0 or 0')).toBe(0);
    expect(ev("m == 'b'", { m: 'b' })).toBe(1);
  });
  it('functions', () => {
    expect(ev('round(3.14159, 2)')).toBe(3.14);
    expect(ev('clamp(12, 0, 10)')).toBe(10);
    expect(ev('lerp(0, 10, 0.25)')).toBe(2.5);
    expect(ev('if(n > 2, 5, 6)', { n: 3 })).toBe(5);
    expect(ev('ease(0.5)')).toBe(0.5);
    expect(ev('max(1, 7, 3)')).toBe(7);
    expect(ev('deg(pi)')).toBe(180);
    expect(ev('floor(log2(1000)) + 1')).toBe(10);
  });
  it('division by zero is non-finite, never a throw', () => {
    expect(ev('1 / 0')).toBe(Infinity);
    expect(Number.isNaN(ev('missing + 1'))).toBe(true);
  });
  it.each([
    ['1 +', /ends too early/],
    ['a = 1', /no assignment/],
    ['a && b', /and/],
    ['a ? b : c', /if\(/],
    ['"x"', /single quotes/],
    ['foo(1)', /Unknown function/],
    ['min(1)', /takes 2 to 10/],
    ['1 < 2 < 3', /chained/],
    ['Value', /not a valid name/],
    ['x.y', /Bad number|Unexpected/],
    ['max', /is a function/],
  ])('rejects %s', (src, msg) => {
    expect(() => parseExpr(src)).toThrow(msg);
  });
  it('type checks texts', () => {
    const types = (n: string) => (n === 'm' ? 'text' : 'number') as 'text' | 'number';
    expect(typeOf(parseExpr("m == 'a'"), types)).toBe('number');
    expect(() => typeOf(parseExpr('m + 1'), types)).toThrow(ExprError);
    expect(() => typeOf(parseExpr('m == 1'), types)).toThrow(/compare/);
    expect(() => typeOf(parseExpr("if(1, 2, 'a')"), types)).toThrow(/Both results/);
  });
  it('splits at top-level commas only', () => {
    expect(splitTopLevel('max(a, b), 0')).toEqual(['max(a, b)', '0']);
  });
});

describe('formats', () => {
  it.each([
    ['', 1234.5678, '1,234.57'],
    ['number:1', 3.14159, '3.1'],
    ['int', 9.6, '10'],
    ['percent', 0.075, '8%'],
    ['percent:1', 0.075, '7.5%'],
    ['currency:USD:0', 1234.5, '$1,235'],
    ['compact', 1530000, '1.5M'],
  ])('%s: %s → %s', (fmt, v, out) => {
    expect(formatValue(v, parseFormat(fmt))).toBe(out);
  });
  it('non-finite shows a dash; texts show as they are', () => {
    expect(formatValue(NaN, null)).toBe('—');
    expect(formatValue('a', null)).toBe('a');
  });
  it('rejects unknown formats', () => {
    for (const f of ['number:9', 'currency:usd', 'pct', 'percent:x']) expect(parseFormat(f)).toBeNull();
  });
});
