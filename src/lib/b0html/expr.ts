// blog0 HTML v1 expressions (spec/b0html/format-v1.md §6). Pure + isomorphic: the validator, the
// server snapshot and the browser runtime all parse, type-check and evaluate with this module.
// Arithmetic only — no assignment, no property access, no calls outside FUNCTIONS. Never eval().

export type ValueType = 'number' | 'text';
export type Value = number | string;

export type Expr =
  | { k: 'num'; v: number }
  | { k: 'text'; v: string }
  | { k: 'name'; v: string }
  | { k: 'neg'; a: Expr }
  | { k: 'not'; a: Expr }
  | { k: 'bin'; op: BinOp; a: Expr; b: Expr }
  | { k: 'call'; fn: string; args: Expr[] };

type BinOp = '+' | '-' | '*' | '/' | '%' | '^' | '<' | '<=' | '>' | '>=' | '==' | '!=' | 'and' | 'or';

export const MAX_EXPR_LENGTH = 300;
export const MAX_TEXT_LITERAL = 64;
export const NAME_RE = /^[a-z][a-z0-9_]{0,31}$/;

/** Function name → [min args, max args]. */
const FUNCTIONS: Record<string, [number, number]> = {
  abs: [1, 1],
  floor: [1, 1],
  ceil: [1, 1],
  sqrt: [1, 1],
  exp: [1, 1],
  ln: [1, 1],
  log10: [1, 1],
  log2: [1, 1],
  round: [1, 2],
  min: [2, 10],
  max: [2, 10],
  clamp: [3, 3],
  lerp: [3, 3],
  if: [3, 3],
  sin: [1, 1],
  cos: [1, 1],
  tan: [1, 1],
  asin: [1, 1],
  acos: [1, 1],
  atan: [1, 1],
  atan2: [2, 2],
  rad: [1, 1],
  deg: [1, 1],
  ease: [1, 1],
  ease_in: [1, 1],
  ease_out: [1, 1],
};

export const FUNCTION_NAMES: readonly string[] = Object.keys(FUNCTIONS);
const KEYWORDS = new Set(['and', 'or', 'not', 'true', 'false', 'pi']);
/** Not usable as value names (§6.4). `x` is the chart variable. */
export const RESERVED_NAMES: ReadonlySet<string> = new Set([...FUNCTION_NAMES, ...KEYWORDS, 'x']);

export class ExprError extends Error {
  readonly kind: 'syntax' | 'type';
  constructor(kind: 'syntax' | 'type', message: string) {
    super(message);
    this.kind = kind;
    this.name = 'ExprError';
  }
}

// ---------------------------------------------------------------------------------------------
// Tokenizer
// ---------------------------------------------------------------------------------------------

type Tok =
  | { t: 'num'; v: number }
  | { t: 'text'; v: string }
  | { t: 'id'; v: string }
  | { t: 'op'; v: string }
  | { t: 'end' };

const OPS = ['<=', '>=', '==', '!=', '+', '-', '*', '/', '%', '^', '<', '>', '(', ')', ','];

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i++;
      continue;
    }
    if (c >= '0' && c <= '9') {
      const m = /^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(src.slice(i));
      if (!m) throw new ExprError('syntax', `Bad number at position ${i + 1}`);
      const after = src[i + m[0].length];
      if (after !== undefined && /[A-Za-z_.]/.test(after)) throw new ExprError('syntax', `Bad number "${src.slice(i, i + m[0].length + 1)}"`);
      out.push({ t: 'num', v: Number(m[0]) });
      i += m[0].length;
      continue;
    }
    if (c === "'") {
      const end = src.indexOf("'", i + 1);
      if (end < 0) throw new ExprError('syntax', 'A text in single quotes is not closed');
      const v = src.slice(i + 1, end);
      if (v.length > MAX_TEXT_LITERAL) throw new ExprError('syntax', `Texts in expressions are at most ${MAX_TEXT_LITERAL} characters`);
      out.push({ t: 'text', v });
      i = end + 1;
      continue;
    }
    if (c === '"') throw new ExprError('syntax', "Use single quotes for text: 'like this'");
    if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_') {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      out.push({ t: 'id', v: m[0] });
      i += m[0].length;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (op) {
      out.push({ t: 'op', v: op });
      i += op.length;
      continue;
    }
    if (c === '&' || c === '|') throw new ExprError('syntax', 'Use "and" / "or" instead of && / ||');
    if (c === '?') throw new ExprError('syntax', 'Use if(condition, a, b) instead of ? :');
    if (c === '=') throw new ExprError('syntax', 'Use == to compare; there is no assignment');
    throw new ExprError('syntax', `Unexpected character "${c}"`);
  }
  out.push({ t: 'end' });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Parser (grammar in format-v1.md §6.2)
// ---------------------------------------------------------------------------------------------

class Parser {
  private i = 0;
  constructor(private readonly toks: Tok[]) {}

  private peek(): Tok {
    return this.toks[this.i];
  }
  private next(): Tok {
    return this.toks[this.i++];
  }
  private isOp(v: string): boolean {
    const t = this.peek();
    return t.t === 'op' && t.v === v;
  }
  private isWord(v: string): boolean {
    const t = this.peek();
    return t.t === 'id' && t.v === v;
  }
  private expectOp(v: string): void {
    if (!this.isOp(v)) throw new ExprError('syntax', `Expected "${v}" ${this.where()}`);
    this.i++;
  }
  private where(): string {
    const t = this.peek();
    if (t.t === 'end') return 'at the end';
    return `before "${t.t === 'num' || t.t === 'id' || t.t === 'op' ? t.v : `'${t.v}'`}"`;
  }

  parse(): Expr {
    const e = this.or();
    if (this.peek().t !== 'end') throw new ExprError('syntax', `Unexpected ${this.where().replace('before ', '')}`);
    return e;
  }
  private or(): Expr {
    let a = this.and();
    while (this.isWord('or')) {
      this.i++;
      a = { k: 'bin', op: 'or', a, b: this.and() };
    }
    return a;
  }
  private and(): Expr {
    let a = this.not();
    while (this.isWord('and')) {
      this.i++;
      a = { k: 'bin', op: 'and', a, b: this.not() };
    }
    return a;
  }
  private not(): Expr {
    if (this.isWord('not')) {
      this.i++;
      return { k: 'not', a: this.not() };
    }
    return this.cmp();
  }
  private cmp(): Expr {
    const a = this.add();
    for (const op of ['<=', '>=', '==', '!=', '<', '>'] as const) {
      if (this.isOp(op)) {
        this.i++;
        const b = this.add();
        if (['<=', '>=', '==', '!=', '<', '>'].some((o) => this.isOp(o))) {
          throw new ExprError('syntax', 'Comparisons cannot be chained; use "and": a < b and b < c');
        }
        return { k: 'bin', op, a, b };
      }
    }
    return a;
  }
  private add(): Expr {
    let a = this.mul();
    while (this.isOp('+') || this.isOp('-')) {
      const op = (this.next() as { v: '+' | '-' }).v;
      a = { k: 'bin', op, a, b: this.mul() };
    }
    return a;
  }
  private mul(): Expr {
    let a = this.unary();
    while (this.isOp('*') || this.isOp('/') || this.isOp('%')) {
      const op = (this.next() as { v: '*' | '/' | '%' }).v;
      a = { k: 'bin', op, a, b: this.unary() };
    }
    return a;
  }
  private unary(): Expr {
    if (this.isOp('-')) {
      this.i++;
      return { k: 'neg', a: this.unary() };
    }
    return this.pow();
  }
  private pow(): Expr {
    const a = this.atom();
    if (this.isOp('^')) {
      this.i++;
      return { k: 'bin', op: '^', a, b: this.unary() };
    }
    return a;
  }
  private atom(): Expr {
    const t = this.next();
    if (t.t === 'num') return { k: 'num', v: t.v };
    if (t.t === 'text') return { k: 'text', v: t.v };
    if (t.t === 'op' && t.v === '(') {
      const e = this.or();
      this.expectOp(')');
      return e;
    }
    if (t.t === 'id') {
      if (t.v === 'true') return { k: 'num', v: 1 };
      if (t.v === 'false') return { k: 'num', v: 0 };
      if (t.v === 'pi') return { k: 'num', v: Math.PI };
      if (t.v === 'and' || t.v === 'or' || t.v === 'not') throw new ExprError('syntax', `"${t.v}" needs a value on each side`);
      if (this.isOp('(')) {
        const arity = FUNCTIONS[t.v];
        if (!arity) throw new ExprError('syntax', `Unknown function "${t.v}"`);
        this.i++;
        const args: Expr[] = [];
        if (!this.isOp(')')) {
          args.push(this.or());
          while (this.isOp(',')) {
            this.i++;
            args.push(this.or());
          }
        }
        this.expectOp(')');
        const [lo, hi] = arity;
        if (args.length < lo || args.length > hi) {
          throw new ExprError('syntax', `${t.v}() takes ${lo === hi ? lo : `${lo} to ${hi}`} argument${hi === 1 ? '' : 's'}, not ${args.length}`);
        }
        return { k: 'call', fn: t.v, args };
      }
      if (FUNCTIONS[t.v]) throw new ExprError('syntax', `"${t.v}" is a function; call it like ${t.v}(…)`);
      if (!NAME_RE.test(t.v)) throw new ExprError('syntax', `"${t.v}" is not a valid name (lowercase letters, digits, _)`);
      return { k: 'name', v: t.v };
    }
    if (t.t === 'end') throw new ExprError('syntax', 'The expression ends too early');
    throw new ExprError('syntax', `Unexpected "${t.v}"`);
  }
}

/** Parses an expression; throws ExprError('syntax'). */
export function parseExpr(src: string): Expr {
  if (src.length > MAX_EXPR_LENGTH) throw new ExprError('syntax', `Expressions are at most ${MAX_EXPR_LENGTH} characters`);
  if (src.trim() === '') throw new ExprError('syntax', 'The expression is empty');
  return new Parser(tokenize(src)).parse();
}

/** Every value name the expression reads (deduplicated). */
export function exprNames(e: Expr, out: Set<string> = new Set()): Set<string> {
  switch (e.k) {
    case 'name':
      out.add(e.v);
      break;
    case 'neg':
    case 'not':
      exprNames(e.a, out);
      break;
    case 'bin':
      exprNames(e.a, out);
      exprNames(e.b, out);
      break;
    case 'call':
      for (const a of e.args) exprNames(a, out);
      break;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Type checking: every name's type is known statically.
// ---------------------------------------------------------------------------------------------

/** Returns the expression's type; unknown names are reported through `unknown` and typed number. */
export function typeOf(e: Expr, types: (name: string) => ValueType | undefined, unknown?: (name: string) => void): ValueType {
  switch (e.k) {
    case 'num':
      return 'number';
    case 'text':
      return 'text';
    case 'name': {
      const t = types(e.v);
      if (!t) {
        unknown?.(e.v);
        return 'number';
      }
      return t;
    }
    case 'neg':
    case 'not':
      if (typeOf(e.a, types, unknown) !== 'number') throw new ExprError('type', `"${e.k === 'neg' ? '-' : 'not'}" needs a number, not a text`);
      return 'number';
    case 'bin': {
      const a = typeOf(e.a, types, unknown);
      const b = typeOf(e.b, types, unknown);
      if (e.op === '==' || e.op === '!=') {
        if (a !== b) throw new ExprError('type', `Cannot compare a ${a} with a ${b} using ${e.op}`);
        return 'number';
      }
      if (a !== 'number' || b !== 'number') {
        throw new ExprError('type', `"${e.op}" works on numbers only; texts can only be compared with == or !=`);
      }
      return 'number';
    }
    case 'call': {
      if (e.fn === 'if') {
        if (typeOf(e.args[0], types, unknown) !== 'number') throw new ExprError('type', 'The condition of if() must be a number or comparison');
        const a = typeOf(e.args[1], types, unknown);
        const b = typeOf(e.args[2], types, unknown);
        if (a !== b) throw new ExprError('type', 'Both results of if() must be numbers, or both texts');
        return a;
      }
      for (const arg of e.args) {
        if (typeOf(arg, types, unknown) !== 'number') throw new ExprError('type', `${e.fn}() takes numbers, not texts`);
      }
      return 'number';
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------------------------

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const truthy = (v: Value) => (typeof v === 'number' ? v !== 0 && !Number.isNaN(v) : v !== '');

function num(v: Value): number {
  return typeof v === 'number' ? v : NaN;
}

/** Evaluates a type-checked expression. Unknown names read as NaN. Never throws. */
export function evaluate(e: Expr, env: (name: string) => Value | undefined): Value {
  switch (e.k) {
    case 'num':
    case 'text':
      return e.v;
    case 'name': {
      const v = env(e.v);
      return v === undefined ? NaN : v;
    }
    case 'neg':
      return -num(evaluate(e.a, env));
    case 'not':
      return truthy(evaluate(e.a, env)) ? 0 : 1;
    case 'bin': {
      if (e.op === 'and') return truthy(evaluate(e.a, env)) && truthy(evaluate(e.b, env)) ? 1 : 0;
      if (e.op === 'or') return truthy(evaluate(e.a, env)) || truthy(evaluate(e.b, env)) ? 1 : 0;
      const a = evaluate(e.a, env);
      const b = evaluate(e.b, env);
      switch (e.op) {
        case '==':
          return a === b ? 1 : 0;
        case '!=':
          return a !== b ? 1 : 0;
      }
      const x = num(a);
      const y = num(b);
      switch (e.op) {
        case '+':
          return x + y;
        case '-':
          return x - y;
        case '*':
          return x * y;
        case '/':
          return x / y;
        case '%':
          return x % y;
        case '^':
          return Math.pow(x, y);
        case '<':
          return x < y ? 1 : 0;
        case '<=':
          return x <= y ? 1 : 0;
        case '>':
          return x > y ? 1 : 0;
        case '>=':
          return x >= y ? 1 : 0;
      }
      return NaN;
    }
    case 'call': {
      if (e.fn === 'if') return truthy(evaluate(e.args[0], env)) ? evaluate(e.args[1], env) : evaluate(e.args[2], env);
      const a = e.args.map((arg) => num(evaluate(arg, env)));
      switch (e.fn) {
        case 'abs':
          return Math.abs(a[0]);
        case 'floor':
          return Math.floor(a[0]);
        case 'ceil':
          return Math.ceil(a[0]);
        case 'sqrt':
          return Math.sqrt(a[0]);
        case 'exp':
          return Math.exp(a[0]);
        case 'ln':
          return Math.log(a[0]);
        case 'log10':
          return Math.log10(a[0]);
        case 'log2':
          return Math.log2(a[0]);
        case 'round': {
          const d = a.length > 1 ? Math.min(6, Math.max(0, Math.round(a[1]))) : 0;
          const f = Math.pow(10, d);
          return Math.round(a[0] * f) / f;
        }
        case 'min':
          return Math.min(...a);
        case 'max':
          return Math.max(...a);
        case 'clamp':
          return Math.min(Math.max(a[0], a[1]), a[2]);
        case 'lerp':
          return a[0] + (a[1] - a[0]) * a[2];
        case 'sin':
          return Math.sin(a[0]);
        case 'cos':
          return Math.cos(a[0]);
        case 'tan':
          return Math.tan(a[0]);
        case 'asin':
          return Math.asin(a[0]);
        case 'acos':
          return Math.acos(a[0]);
        case 'atan':
          return Math.atan(a[0]);
        case 'atan2':
          return Math.atan2(a[0], a[1]);
        case 'rad':
          return (a[0] * Math.PI) / 180;
        case 'deg':
          return (a[0] * 180) / Math.PI;
        case 'ease': {
          const t = clamp01(a[0]);
          return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        }
        case 'ease_in': {
          const t = clamp01(a[0]);
          return t * t * t;
        }
        case 'ease_out': {
          const t = clamp01(a[0]);
          return 1 - Math.pow(1 - t, 3);
        }
      }
      return NaN;
    }
  }
}

/** Truthiness as used by data-b0-when / data-b0-class. */
export function isTrue(v: Value): boolean {
  return truthy(v);
}

/** Splits "a, b" at top-level commas (commas inside function calls stay). */
export function splitTopLevel(src: string, sep = ','): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = false;
  let start = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "'") quote = !quote;
    else if (!quote && c === '(') depth++;
    else if (!quote && c === ')') depth--;
    else if (!quote && depth === 0 && c === sep) {
      parts.push(src.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(src.slice(start));
  return parts.map((p) => p.trim());
}
