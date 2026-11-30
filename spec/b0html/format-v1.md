# blog0 HTML — format v1

**Status:** v1, 2026-11-30 (validator 1.0.0, SMA-91). Normative: the validator, the runtime and the author prompt
(`author-prompt.md`) all follow this document. Where they disagree, this document wins and the
others are bugs.

Capability that uses it: `spec/capabilities/html-mode.md`. Examples (also validator fixtures):
`spec/b0html/examples/`.

## 1. What it is

blog0 HTML is a small, strict dialect of HTML for interactive explainers. An author (usually with
their own AI) writes one `.html` file; it opens and works in any browser on its own, and blog0
shows it inline, on-theme, as an article's **HTML** mode.

Principles:

1. **No author code.** No JavaScript, no CSS, no external resources. Every behaviour comes from
   blog0 components; every look comes from blog0 classes. This is what makes the file safe,
   on-theme and durable.
2. **Values, controls, bindings.** Interactivity is one idea: controls set named values; content
   reads them through simple arithmetic expressions.
3. **Allow-list only.** Anything not listed in this document is rejected. There is no "probably
   fine".
4. **The same file everywhere.** The file the author tested locally is the file blog0 shows; blog0
   only removes the runtime line and moves embedded images into its media library.

## 2. The file

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Title of the explainer</title>
<script src="https://blog0.smalltech.in/b0/v1/runtime.js" defer></script>
</head>
<body>
<b0-doc version="1">
  … content …
</b0-doc>
</body>
</html>
```

Rules:

- `<!doctype html>` is required.
- `<html>` may carry only `lang`.
- `<head>` may contain only, each at most once:
  - `<meta charset="utf-8">` (required),
  - `<meta name="viewport" content="…">`,
  - `<meta name="description" content="…">` (≤ 300 characters),
  - `<title>` with text only (≤ 200 characters),
  - the **runtime line** (required): exactly `<script src="RUNTIME" defer></script>` with no other
    attributes and no content, where `RUNTIME` is `https://blog0.smalltech.in/b0/v1/runtime.js`
    (a self-hosted blog0 instance also accepts `<its own origin>/b0/v1/runtime.js`).
- `<body>` contains exactly one element, `<b0-doc version="1">`, and nothing else except
  whitespace and comments.
- HTML comments are allowed anywhere and are discarded.
- **Any HTML parse error rejects the file** (`B0_PARSE`). The browser would silently repair it,
  but repairs change structure and are a classic route around sanitisers. Practical consequence:
  custom elements are never self-closed — write `<b0-calc …></b0-calc>`, not `<b0-calc … />`.
  (Self-closing is fine inside `<svg>`.)

## 3. Allowed HTML

Inside `<b0-doc>`, these standard elements are allowed. Headings start at `h2`: the article's
title is the page's `h1`.

| Group | Elements |
|---|---|
| Blocks | `h2` `h3` `h4` `p` `ul` `ol` `li` `blockquote` `pre` `hr` `section` `figure` `figcaption` |
| Tables | `table` `caption` `thead` `tbody` `tfoot` `tr` `th` `td` |
| Inline | `a` `abbr` `b` `br` `cite` `code` `em` `i` `kbd` `mark` `q` `s` `small` `span` `strong` `sub` `sup` `time` `u` |
| Media | `img`, `svg` (§4) |
| blog0 | the components in §7 |

Attributes allowed on every element above:

| Attribute | Rule |
|---|---|
| `id` | `[a-z][a-z0-9-]{0,63}`, unique in the document |
| `class` | only classes from §5, space-separated |
| `title`, `lang`, `dir` | plain values |
| `aria-label` | ≤ 200 characters |
| `aria-describedby` | space-separated ids that exist in the document |
| `aria-hidden` | `true` or `false` |
| `data-b0-when`, `data-b0-class` | bindings, §8 |
| `data-b0-text`, `data-b0-format` | only on `span` (and SVG `text`/`tspan`), §8 |

Element-specific attributes:

| Element | Attributes |
|---|---|
| `a` | `href` (§10) |
| `ol` | `start`, `reversed` |
| `th` | `scope`, `colspan`, `rowspan` |
| `td` | `colspan`, `rowspan` |
| `img` | `src` (§10, required), `alt` (required; `alt=""` only for decorative images), `width`, `height` |
| `time` | `datetime` |

Everything else is rejected, including but not limited to: `script`, `style`, `link`, `iframe`,
`frame`, `object`, `embed`, `form`, `input`, `button`, `select`, `textarea`, `canvas`, `video`,
`audio`, `template`, `slot`, `noscript`, `base`, `meta` (outside `head`), `math`, `details`,
`div`, `h1`, `h5`, `h6`; any `on*` attribute; `style`; `srcset`; `target`; `rel`; `tabindex`;
`contenteditable`; `role` (outside SVG roots, §4); any `data-*` not defined here. Links get
`rel`/`target` from blog0, as in Read.

## 4. Inline SVG

`svg` is the way to draw diagrams. Allowed elements inside it:

`svg` `g` `defs` `title` `desc` `path` `rect` `circle` `ellipse` `line` `polyline` `polygon`
`text` `tspan` `marker` `use` `clipPath`

Attributes:

| Attribute | Rule |
|---|---|
| `viewBox` | required on the outer `svg`; four numbers |
| `width`, `height` | numbers; the outer `svg` always scales to the column width |
| `preserveAspectRatio` | standard values |
| `xmlns` | only `http://www.w3.org/2000/svg` |
| `role`, `aria-label` | outer `svg` only; `role="img"` with an `aria-label` is required unless `aria-hidden="true"` |
| `id`, `class` | as in §3 (classes from §5) |
| geometry | `x` `y` `x1` `y1` `x2` `y2` `cx` `cy` `r` `rx` `ry` `d` `points` `dx` `dy` — numbers / path data only |
| `transform` | only `translate`, `rotate`, `scale`, `matrix` with numbers |
| stroke & opacity | `stroke-width` `stroke-linecap` `stroke-linejoin` `stroke-dasharray` `stroke-dashoffset` `opacity` `fill-opacity` `stroke-opacity` |
| `fill`, `stroke` | only `none`, `currentColor` — colour comes from classes (§5) |
| text | `font-size` (number), `font-weight` (`400`–`700`, `bold`, `normal`), `text-anchor`, `dominant-baseline` |
| markers | `marker-start` `marker-mid` `marker-end` = `url(#id)`; on `marker`: `markerWidth` `markerHeight` `refX` `refY` `orient` `markerUnits` |
| `clip-path` | `url(#id)` of a `clipPath` in the same document |
| `href` | on `use` only, `#id` of an element in the same `svg` |
| bindings | `data-b0-when`, `data-b0-class`, `data-b0-bind-*`, `data-b0-translate`, `data-b0-rotate`, `data-b0-origin`, `data-b0-scale`, `data-b0-text` + `data-b0-format` (`text`/`tspan`) — §8 |

Not allowed: `foreignObject`, `script`, `style`, `image`, `a`, `animate*`, `set`, `filter`,
gradients, `pattern`, `mask`, `xlink:*`, `font-family`, colours as literals. Motion comes from
`b0-play` (§7.10) and bindings, never SMIL.

## 5. Classes (the only styling)

There is no CSS. These classes are the complete styling vocabulary; any other class is rejected.

**Colour.** Each colour is a blog0 design token and changes with light/dark.

| Family | Classes |
|---|---|
| SVG fill | `b0-fill-{c}` |
| SVG stroke | `b0-stroke-{c}` |
| HTML text colour | `b0-ink-{c}` (on `span`, `p`, `strong`, `em`, `li`, `th`, `td` only) |

`{c}` ∈ `text` `muted` `faint` `accent` `accent-soft` `surface` `surface2` `bg` `border` `s1`
`s2` `s3` `s4` `s5` `s6`. `s1`–`s6` are the chart series colours (`s1` = accent); their values
are set with the design system and must pass contrast checks in both themes.

**Layout and type.**

| Class | On | Effect |
|---|---|---|
| `b0-lead` | `p` | larger intro paragraph |
| `b0-wide` | `figure` `section` `table` `svg` `b0-chart` `b0-steps` `b0-hotspots` | breaks out to the wide column on desktop |
| `b0-cols-2` | `section` | two columns on desktop, stacked on phones; for text: its `h2`, charts, tables, figures, `svg` and layout components span both columns |
| `b0-center` | `p` `figure` `section` | centred |
| `b0-hl` | `span` `mark` `strong` | accent highlight |
| `b0-label` | SVG `text`/`tspan` | small mono diagram label |
| `b0-mono` | `span`, SVG `text` | monospace |

**Same-family rule.** If an element ends up with two classes of one family (for example
`b0-fill-surface` statically and `b0-fill-accent` from `data-b0-class`), the class added by the
binding wins while its condition is true.

## 6. Values and expressions

### 6.1 Named values

A **named value** is a number or a text that changes as the reader interacts. Each is defined
by exactly one element with a `name` attribute:

| Defined by | Type | Range |
|---|---|---|
| `b0-slider` | number | `min`…`max` |
| `b0-toggle` | number | `1` on, `0` off |
| `b0-choice` | text | one of its option values |
| `b0-steps` (with `name`) | number | `1`…number of steps |
| `b0-tabs` (with `name`) | number | `1`…number of tabs |
| `b0-play` | number | `from`…`to` |
| `b0-calc` | number | its expression |

Names: `[a-z][a-z0-9_]{0,31}`, unique in the document, not a reserved word (§6.4). A name can
be used anywhere in the document, before or after the element that defines it. At most 100
named values per document.

### 6.2 Expressions

Expressions appear in `expr`, `data-b0-*` bindings and some numeric attributes. They are
arithmetic, never code: no assignment, no loops, no property access, no calls except the listed
functions. Maximum 300 characters.

```
expr    = or
or      = and { "or" and }
and     = not { "and" not }
not     = "not" not | cmp
cmp     = add [ ( "<" | "<=" | ">" | ">=" | "==" | "!=" ) add ]
add     = mul { ( "+" | "-" ) mul }
mul     = unary { ( "*" | "/" | "%" ) unary }
unary   = "-" unary | pow
pow     = atom [ "^" unary ]                       (right-associative; -2^2 = -4)
atom    = number | text | name | call | "(" expr ")"
call    = function "(" [ expr { "," expr } ] ")"
number  = digit { digit } [ "." digit { digit } ] [ ( "e" | "E" ) [ "+" | "-" ] digit { digit } ]
text    = "'" { any character except "'" } "'"       (≤ 64 characters; single quotes)
name    = [a-z][a-z0-9_]{0,31}
```

- Truth: comparisons and `and`/`or`/`not` give `1` or `0`; any non-zero number is true.
  `true` = 1, `false` = 0.
- Text exists only to compare a `b0-choice` value: `model == 'b'`. Text in arithmetic, or
  comparing text with a number, is a validation error (`B0_EXPR_TYPE`): every name's type is
  known statically.
- Division by zero and other undefined results give a non-finite value. It is displayed as `—`,
  hides a chart point, and makes a numeric binding keep its previous value.
- Write `<` and `>` directly; they are valid inside HTML attribute values.

### 6.3 Functions

| Function | Meaning |
|---|---|
| `abs(x)` `floor(x)` `ceil(x)` `sqrt(x)` `exp(x)` `ln(x)` `log10(x)` `log2(x)` | usual |
| `round(x)` / `round(x, d)` | to the nearest integer / to `d` decimals (0–6) |
| `min(a, b, …)` `max(a, b, …)` | 2–10 arguments |
| `clamp(x, lo, hi)` | `min(max(x, lo), hi)` |
| `lerp(a, b, t)` | `a + (b - a) * t` |
| `if(c, a, b)` | `a` when `c` is true, else `b`; `a` and `b` have the same type |
| `sin(x)` `cos(x)` `tan(x)` `asin(x)` `acos(x)` `atan(x)` `atan2(y, x)` | radians |
| `rad(deg)` `deg(rad)` | angle conversion |
| `ease(t)` `ease_in(t)` `ease_out(t)` | cubic easing on `t` clamped to 0…1 |

Constant: `pi`.

### 6.4 Reserved words

Not usable as names: every function name, `pi`, `x` (the chart variable, §7.13), `true`,
`false`, `and`, `or`, `not`.

### 6.5 Evaluation

Values form a dependency graph. A cycle (a `b0-calc` that depends on itself through others) is a
validation error (`B0_CYCLE`). When a control changes, every dependent value and binding updates
in the same frame. Initial values come from each control's `value` (or its default).

## 7. Components

Common rules:

- Components are custom elements named `b0-*`. Each lists its allowed attributes; anything else
  is rejected. In addition, every component accepts `id` and `class` (§5), and every component
  except `b0-doc` and the child components below accepts `data-b0-when` (§8).
- **Placement:** child components (`b0-tab`, `b0-side`, `b0-step`, `b0-stage`, `b0-prompt`,
  `b0-answer`, `b0-option`, `b0-series`, `b0-data`, `b0-mark`, `b0-hotspot`) are allowed only as
  direct children of their parent, and the parent allows only them (plus whitespace and comments).
- A component may not contain another of the same kind (no steps inside steps). Controls
  (`b0-slider`, `b0-toggle`, `b0-choice`, `b0-play`) may appear in any flow content, including
  inside steps and tabs, and keep their value while hidden.
- `label` attributes are plain text, ≤ 120 characters, and are what screen readers announce.
- Boolean attributes (`open`, `correct`, `multiple`, `loop`, `autoplay`) are written bare.
- "Flow content" means the HTML of §3 plus the components allowed at that point.

### 7.1 `b0-doc`
Root. Attribute `version="1"` (required). Children: flow content.

### 7.2 `b0-note`
Callout box. Attributes: `kind` = `note` (default) | `key` | `warn`; optional `label` (heading
text). Children: flow content without other `b0-note`.

### 7.3 `b0-reveal`
Hides detail until the reader asks. Attributes: `label` (required, the button text); `open`.
Children: flow content.

### 7.4 `b0-tabs` + `b0-tab`
Alternative views of one thing. `b0-tabs`: optional `name` (number value, 1-based selected tab),
optional `value` (initially selected tab, default 1). Children: 2–8 `b0-tab`, each with `label`
(required) and flow content. Keyboard: arrow keys move between tabs.

### 7.5 `b0-compare` + `b0-side`
Two things side by side (stacked on phones). Children: exactly 2 `b0-side`, each with `label`
(required) and flow content.

### 7.6 `b0-steps` + `b0-stage` + `b0-step`
A walkthrough shown one step at a time, with Back/Next, a step counter and arrow keys.
`b0-steps`: optional `name` (number value, current step, 1-based), optional `value` (initial step,
default 1). Children: optional `b0-stage` first (flow content shown on every step, usually the
diagram that reacts to the step), then 2–30 `b0-step`, each with `label` (required) and flow
content.

### 7.7 `b0-quiz` + `b0-prompt` + `b0-answer`
A check-yourself question. Nothing is recorded or sent anywhere. `b0-quiz`: optional `multiple`
(more than one correct answer: checkboxes and a **Check** button; otherwise choosing an answer
checks it). Children: exactly one `b0-prompt` (flow content: the question) first, then 2–6
`b0-answer`. `b0-answer`: optional `correct`, optional `feedback` (plain text, ≤ 300
characters, shown after checking); content: inline HTML. At least one answer is `correct`;
without `multiple`, exactly one. Readers can try again.

### 7.8 `b0-slider`
Attributes: `name` (required), `label` (required), `min`, `max` (required, numbers, `min < max`),
`step` (number > 0; default `(max - min) / 100`), `value` (initial, default `min`, within range),
`format` (§9, for the displayed value). Renders the label, the current value and a native range
control.

### 7.9 `b0-toggle`
Attributes: `name`, `label` (required); `value` = `off` (default) | `on`. Value `1`/`0`.

### 7.10 `b0-play`
A play/pause button and scrub bar that runs a value from `from` to `to`: the way to animate.
Attributes: `name`, `label` (required); `from` (default 0), `to` (default 1), `duration` (seconds,
required, 0.2–120); `loop`; `autoplay`. `autoplay` is ignored when the reader prefers reduced
motion; playback never starts on its own then. The value moves linearly; use `ease(…)` in
expressions for easing.

### 7.11 `b0-choice` + `b0-option`
A segmented choice. `b0-choice`: `name`, `label` (required); `value` (initial option, default the
first). Children: 2–8 `b0-option`, each with `value` (required, `[a-z0-9_-]{1,32}`, unique) and
text content (the visible label, ≤ 60 characters).

### 7.12 `b0-calc`
Defines a derived number; not displayed. Attributes: `name`, `expr` (required). Empty.

### 7.13 `b0-value`
Shows a value inline in text. Attributes: `expr` (required), `format` (§9). Empty.

### 7.14 `b0-chart` + `b0-series` | `b0-data` + `b0-mark`
A chart drawn by blog0 (axes, gridlines, legend, tooltips, theme colours).

`b0-chart` attributes: `type` = `line` | `area` | `bar` | `scatter` (required); `label`
(required, the chart's accessible title); `x-label`, `y-label`; `x-format`, `y-format` (§9);
`y-min`, `y-max` (expressions; default: fit the data); `x`, `y` (only with `b0-data`, see below).

Children, one of:

- 1–6 `b0-series` (functions of `x`): `label` (required), `expr` (required; may use `x` and any
  name), `from`, `to` (expressions, required), `step` (expression, default `(to - from) / 100`),
  `color` = `s1`…`s6` (default by order). At most 2,000 points per series.
- exactly one `b0-data`: CSV text. The first row holds column names (`[a-z][a-z0-9_]{0,31}`);
  every other cell is a number. ≤ 2,000 rows, ≤ 12 columns. The chart's `x` names the x column
  and `y` lists 1–6 y columns, comma-separated.
  **Bars by category** (v1 addition, 2026-11-30): in a `type="bar"` chart the x column may hold
  text labels instead of numbers (plain text without commas, ≤ 60 characters, not empty). The chart
  is then drawn as horizontal bars, one row per label in the order written, labels on the left
  and the value axis (`y-format`, `y-label`, `y-min`, `y-max`) along the bottom; `x-format` is
  unused and `b0-mark` is not allowed. Text anywhere else in the table is still rejected.
  **`y-labels`** (v1 addition, 2026-11-30): with `b0-data`, optional legend names for the `y`
  columns, comma-separated, one per column in the same order, each 1–60 characters; without it
  the legend shows the column names.

Plus 0–6 `b0-mark`: a labelled vertical line at `x` (expression, required), with `label`
(required). `data-b0-when` is allowed on `b0-series` and `b0-mark` to show or hide them.

Charts update live when the values they read change. Every chart also gets a visually hidden
data table for screen readers.

### 7.14a `b0-info` (v1 addition, checker 1.2.0)
A small "i" placed right after a word that opens a short explanation (tap, click, Enter/Space;
Escape or a click elsewhere closes it). Attribute: optional `label` (the term, ≤ 60 characters,
shown as the card's heading). Content: inline HTML only, the explanation. Allowed wherever inline
text is. Without JavaScript the explanation reads in parentheses. Left out of the text version.

### 7.15 `b0-hotspots` + `b0-hotspot`
Numbered pins on a picture that open short explanations. Children: exactly one `img` or `svg`
first, optional `figcaption`, then 1–20 `b0-hotspot`: `x`, `y` (required, 0–100, percent of the
picture), `label` (required, ≤ 60 characters), content: flow content without components. Pins
are keyboard-focusable and numbered in document order.

## 8. Bindings (any element)

Bindings make ordinary elements react to values.

| Binding | Allowed on | Effect |
|---|---|---|
| `data-b0-when="expr"` | any element inside `b0-doc` except `b0-doc` and the child components of §7 (but including `b0-series` and `b0-mark`) | shown only while `expr` is true |
| `data-b0-class="cls: expr; cls: expr"` | any element that may carry `class` | adds each §5 class while its `expr` is true (1–6 pairs) |
| `data-b0-text="expr"` + optional `data-b0-format` | `span`, SVG `text`, SVG `tspan` | replaces the element's text with the formatted value; the written text is the no-JS fallback |
| `data-b0-bind-ATTR="expr"` | SVG elements; `ATTR` ∈ `x` `y` `x1` `y1` `x2` `y2` `cx` `cy` `r` `rx` `ry` `width` `height` `opacity` `fill-opacity` `stroke-opacity` `stroke-width` `stroke-dashoffset` | sets the attribute to the value; overrides a static value of the same attribute |
| `data-b0-translate="ex, ey"`, `data-b0-rotate="deg"`, `data-b0-origin="ox, oy"`, `data-b0-scale="s"` | SVG elements without a static `transform` (wrap in a `g` if needed) | composes `translate · rotate(about origin) · scale` into `transform` |

`b0-value` is the HTML shorthand for `<span data-b0-text>`; in SVG, custom elements don't render,
so use `data-b0-text` on `tspan`.

## 9. Formats

`format`, `x-format`, `y-format` and `data-b0-format` take:

| Format | Example (value → shown) |
|---|---|
| `number` (default) | `1234.5678` → `1,234.57` (≤ 2 decimals, trailing zeros trimmed) |
| `number:N` | `number:1`: `3.14159` → `3.1` (N = 0–6, fixed) |
| `int` | `9.6` → `10` |
| `percent` / `percent:N` | `0.075` → `8%` / `percent:1` → `7.5%` |
| `currency:CODE` / `currency:CODE:N` | `currency:USD:0`: `1234.5` → `$1,235` (ISO 4217 code) |
| `compact` | `1530000` → `1.5M` |

Numbers use the site's locale. Non-finite values show `—`.

## 9a. The article head

blog0 shows the article's own head above the content in HTML mode, as in Read: topic, title,
standfirst, author, date and the authorship label (AI-Crafted or Hand-Crafted). The file does not repeat them; its content
starts after the headline. The standalone preview shows a placeholder head made from `<title>`
and the meta description, so authors see where it goes.

## 10. Links and images

- `a href`: `https:`, `http:`, `mailto:`, or `#id` of an element in the document. Nothing else
  (`javascript:`, `data:`, relative paths and other schemes are rejected, including when
  disguised with entities, whitespace or case).
- An `#id` link scrolls to its target and first opens whatever hides it: the `b0-reveal` it is
  in, its `b0-tab`, its `b0-step`, its `b0-hotspot`. The same happens when the page is opened at
  `…#id`.
- `img src`: `data:image/png|jpeg|webp|gif;base64,…`, ≤ 2 MB decoded each, bytes must match the
  declared type. Or a URL on the site's own `/media/` path. Nothing else: no external images
  (they leak readers' visits and rot) and no relative paths (the file must stand alone).
- On upload, blog0 moves every `data:` image into its media library and rewrites `src` to the
  `/media/` URL. The author keeps using `data:` URLs in their own copy.

## 11. Limits

| Limit | Value |
|---|---|
| File size (including embedded images) | 5 MB |
| Elements | 10,000 |
| Nesting depth | 32 |
| Named values | 100 |
| Expression length | 300 characters |
| Charts | 20 |
| Points per series / CSV rows | 2,000 |
| `label` / `b0-option` text / `feedback` | 120 / 60 / 300 characters |

## 12. Validation

The validator is code, not AI: the same file always gets the same answer.

1. Parse with a standards-compliant HTML parser; any parse error → `B0_PARSE`.
2. Check the document shape (§2), then walk the tree checking every element, attribute, class,
   URL, placement rule, limit and expression against this document.
3. Type-check all expressions and build the value graph (unknown names, duplicates, cycles).
4. **Rebuild, don't trust.** The stored content is re-serialised from the validated tree using
   only allow-listed elements and attributes; the uploaded bytes are never stored as the content.

Issues have the shape `{ severity: 'error' | 'warning', code, message, line, column, path }`.
`path` is a readable locator (`b0-steps > b0-step[3] > p`). Any error rejects the file; warnings
don't.

| Code | Severity | When |
|---|---|---|
| `B0_PARSE` | error | the HTML parser reported an error |
| `B0_NOT_B0HTML` | error | no doctype, no `b0-doc`, or not an HTML document |
| `B0_VERSION_UNSUPPORTED` | error | `version` missing or not `1` |
| `B0_HEAD_INVALID` | error | anything in `head` not allowed by §2, or the runtime line is missing/altered |
| `B0_BODY_INVALID` | error | `body` holds anything besides the one `b0-doc` |
| `B0_ELEMENT_NOT_ALLOWED` | error | element not in §3, §4 or §7 |
| `B0_ATTRIBUTE_NOT_ALLOWED` | error | attribute not allowed on that element |
| `B0_ATTRIBUTE_MISSING` | error | a required attribute is absent |
| `B0_ATTRIBUTE_INVALID` | error | a value breaks its rule (unknown class, bad id, number out of range, …) |
| `B0_PLACEMENT` | error | wrong parent, wrong children, wrong count, nesting of the same component |
| `B0_URL_NOT_ALLOWED` | error | a link or image URL outside §10 |
| `B0_IMAGE_INVALID` | error | undecodable, mismatched or oversized embedded image |
| `B0_DUPLICATE_ID` | error | two elements share an `id` |
| `B0_NAME_DUPLICATE` / `B0_NAME_RESERVED` / `B0_NAME_UNKNOWN` | error | named-value problems |
| `B0_EXPR_SYNTAX` / `B0_EXPR_TYPE` | error | expression problems |
| `B0_CYCLE` | error | `b0-calc` values depend on each other in a loop |
| `B0_LIMIT` | error | a §11 limit is exceeded |
| `B0_UNUSED_VALUE` | warning | a named value that no expression reads (the control still works; its value just changes nothing) |
| `B0_DECORATIVE_IMAGE` | warning | `alt=""`: confirm the image carries no information |

## 13. Rendering contract

**On blog0.** The validated content of `b0-doc` renders inline in the article's HTML mode, inside
`<div class="b0doc" data-b0-version="1">`, styled by blog0's stylesheet and following the site
theme (including live OS theme changes). The page loads blog0's own copy of the runtime. The
server evaluates every expression at the initial values and writes the results into the HTML
(`b0-value` text, `data-b0-text`, hidden `data-b0-when`, bound attributes and classes, controls as
"label: value" text), so readers without JavaScript, and search engines, see a correct static
snapshot; steps, tabs and reveals show all their parts. Charts are drawn by the server too, at
the initial values, with the same drawing code the runtime uses (svg, legend, screen-reader data
table, marked `data-b0-ssr`); the runtime replaces them with live charts. The component stylesheet
is part of the server HTML, so the page is styled before and without the runtime.

**Standalone (the author's browser).** Opening the file loads the runtime from the URL in its
head. The runtime injects the blog0 stylesheet (both themes; follows the OS), runs the same
validator, and shows a **dev bar** above the content: format version, validation result (✓ or
the list of issues with their paths), a Light / Dark / OS theme switch and a Desktop / Phone
width switch. Issues are also logged to the console. The dev bar is never part of the content.
The browser has already parsed (and repaired) the file by then, so the standalone check reports
paths but no line numbers and cannot see parse errors; the desk's check on upload is
authoritative.

**Both.** Controls are keyboard-operable with visible focus and announced labels. `b0-play` never
autoplays under reduced motion. Colours come only from tokens, so contrast holds in both themes.
The HTML mode never appears in the RSS feed or the newsletter, which carry the Read text.

## 14. Versioning

- `version="1"` and the `/b0/v1/` runtime path name the major version.
- Within v1, changes are additive only (new components, attributes, classes, functions, formats).
  A file valid under v1 stays valid and renders the same.
- A breaking change is v2: a new runtime path `/b0/v2/`, a new validator. The v1 runtime and
  validator stay served forever, and v1 files keep working.
- A file using a v1 addition that the receiving blog0 doesn't know yet is rejected with the usual
  "not allowed" codes, never half-rendered.

## 15. Not in v1

Author JavaScript or CSS, games, `canvas`/WebGL, audio and video, external libraries, fonts or
images, forms that submit, network access, storage, and per-reader tracking.

Recorded paths for later (each is a separate decision, not implied by v1):

- **Sandboxed embeds** for games and custom simulations: a `b0-embed` component that runs
  author code in an isolated frame. It would be the only exception to §1.1 and would ship as a
  v1 addition or in v2.
- **AI conversion** on the desk: turning arbitrary HTML into blog0 HTML, with follow-up prompts.
  Its output would pass the same validator; it can't make author code safe, which is why embeds
  are a separate item.
- More components, added from real posts that needed them.
